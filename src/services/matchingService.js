// SmartScribe Matching, Ranking & Backup Service
// Rules:
// - Eligibility uses ONLY the admin-set MAXIMUM volunteer qualification per student level.
// - Filters: active user, verified proof (if rule enabled), available on (exam_date, session_slot),
//   language match (if rule enabled), compatible assistance_type, STEM check (if rule enabled),
//   not double-booked on (exam_date, session_slot).
// - Ranking: same city first -> highest avg_rating -> highest completed_count.
// - Backups: up to 3 ranked backups offered/queued. A backup is confirmed only after accepting.
// - If primary rejects -> offer next eligible candidate.
// - If accepted primary withdraws or removes availability -> recheck backups & offer next eligible.
// - If none remain -> mark 'No Volunteer Found' and alert Admin.

const db = require('../config/db');

const QUAL_RANK = {
  higher_secondary: 1,
  graduate: 2,
  postgraduate: 3
};

function parseJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (!val) return [];
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function addTimelineEvent(conn, requestId, title, detail, state = 'done', createdBy = null) {
  await conn.query(
    `INSERT INTO request_timeline (request_id, event_title, event_detail, event_state, created_by)
     VALUES (?, ?, ?, ?, ?)`,
    [requestId, title, detail, state, createdBy]
  );
}

async function createAdminAlert(conn, requestId, alertType, message) {
  await conn.query(
    `INSERT INTO admin_alerts (request_id, alert_type, message, is_resolved)
     VALUES (?, ?, ?, 0)`,
    [requestId, alertType, message]
  );
  await conn.query(
    `UPDATE exam_requests SET needs_admin_attention = 1 WHERE id = ?`,
    [requestId]
  );
}

// Check whether a specific volunteer is eligible and unbooked for a given request
async function isVolunteerEligible(conn, volunteerId, request, excludeRequestId = null) {
  const [rows] = await conn.query(
    `SELECT u.id, u.full_name, u.city, u.is_active,
            vp.qualification_level, vp.is_stem, vp.languages, vp.assistance_types,
            vp.verification_status, vp.proof_filename, vp.avg_rating, vp.completed_count
     FROM users u
     JOIN volunteer_profiles vp ON vp.user_id = u.id
     WHERE u.id = ? AND u.role = 'volunteer'`,
    [volunteerId]
  );
  if (rows.length === 0) return { ok: false, reason: 'Volunteer not found' };
  const v = rows[0];
  if (!v.is_active) return { ok: false, reason: 'Account inactive' };

  const [ruleRows] = await conn.query(
    `SELECT * FROM eligibility_rules WHERE student_level = ? LIMIT 1`,
    [request.education_level]
  );
  const rule = ruleRows[0] || {
    max_volunteer_qualification: 'postgraduate',
    require_verified_proof: 1,
    require_exact_language: 1,
    require_stem_for_science: 0
  };

  if (rule.require_verified_proof && v.verification_status !== 'verified') {
    return { ok: false, reason: 'Volunteer is not verified' };
  }

  // MAXIMUM volunteer qualification check
  const volRank = QUAL_RANK[v.qualification_level] || 0;
  const maxRank = QUAL_RANK[rule.max_volunteer_qualification] || 3;
  if (volRank > maxRank) {
    return { ok: false, reason: `Exceeds maximum qualification (${rule.max_volunteer_qualification})` };
  }

  if (rule.require_exact_language) {
    const langs = parseJsonArray(v.languages).map((l) => String(l).toLowerCase());
    if (!langs.includes(String(request.exam_language).toLowerCase())) {
      return { ok: false, reason: 'Language mismatch' };
    }
  }

  const types = parseJsonArray(v.assistance_types).map((t) => String(t).toLowerCase());
  const reqType = String(request.assistance_type).toLowerCase();
  const typeMatch = types.includes('both') || types.includes(reqType);
  if (!typeMatch) {
    return { ok: false, reason: 'Assistance type mismatch' };
  }

  if (rule.require_stem_for_science && request.is_stem_subject && !v.is_stem) {
    return { ok: false, reason: 'STEM background required' };
  }

  // Check availability for exact date & session
  const [avail] = await conn.query(
    `SELECT id FROM volunteer_availability
     WHERE volunteer_id = ? AND available_date = ? AND session_slot = ?`,
    [volunteerId, request.exam_date, request.session_slot]
  );
  if (avail.length === 0) {
    return { ok: false, reason: 'Not available on requested date/session' };
  }

  // Double-booking check: volunteer cannot be offered or accepted on another active request same date+session
  const [conflicts] = await conn.query(
    `SELECT ra.id
     FROM request_assignments ra
     JOIN exam_requests er ON er.id = ra.request_id
     WHERE ra.volunteer_id = ?
       AND er.exam_date = ?
       AND er.session_slot = ?
       AND er.status IN ('Pending', 'Offered', 'Accepted')
       AND ra.status IN ('offered', 'accepted')
       AND er.id != ?
     LIMIT 1`,
    [volunteerId, request.exam_date, request.session_slot, excludeRequestId || request.id]
  );
  if (conflicts.length > 0) {
    return { ok: false, reason: 'Already booked or offered in the same date/session' };
  }

  return { ok: true, volunteer: v };
}

// Find and rank all eligible, unbooked volunteers for a request
async function findRankedCandidates(conn, request, excludeVolunteerIds = []) {
  const [ruleRows] = await conn.query(
    `SELECT * FROM eligibility_rules WHERE student_level = ? LIMIT 1`,
    [request.education_level]
  );
  const rule = ruleRows[0] || {
    max_volunteer_qualification: 'postgraduate',
    require_verified_proof: 1,
    require_exact_language: 1,
    require_stem_for_science: 0
  };
  const maxRank = QUAL_RANK[rule.max_volunteer_qualification] || 3;

  const [candidates] = await conn.query(
    `SELECT u.id, u.full_name, u.city, u.public_id,
            vp.qualification_level, vp.qualification_label, vp.is_stem,
            vp.languages, vp.assistance_types, vp.verification_status,
            vp.avg_rating, vp.completed_count
     FROM users u
     JOIN volunteer_profiles vp ON vp.user_id = u.id
     JOIN volunteer_availability va
       ON va.volunteer_id = u.id
      AND va.available_date = ?
      AND va.session_slot = ?
     WHERE u.role = 'volunteer'
       AND u.is_active = 1`,
    [request.exam_date, request.session_slot]
  );

  // Get volunteers already booked/offered for this date + session on other requests
  const [bookedRows] = await conn.query(
    `SELECT DISTINCT ra.volunteer_id
     FROM request_assignments ra
     JOIN exam_requests er ON er.id = ra.request_id
     WHERE er.exam_date = ?
       AND er.session_slot = ?
       AND er.status IN ('Pending', 'Offered', 'Accepted')
       AND ra.status IN ('offered', 'accepted')
       AND er.id != ?`,
    [request.exam_date, request.session_slot, request.id]
  );
  const bookedSet = new Set(bookedRows.map((r) => r.volunteer_id));
  const excludeSet = new Set(excludeVolunteerIds);

  const reqCity = String(request.city).trim().toLowerCase();
  const reqLang = String(request.exam_language).trim().toLowerCase();
  const reqType = String(request.assistance_type).trim().toLowerCase();

  const filtered = candidates.filter((v) => {
    if (excludeSet.has(v.id)) return false;
    if (bookedSet.has(v.id)) return false;
    if (rule.require_verified_proof && v.verification_status !== 'verified') return false;
    if ((QUAL_RANK[v.qualification_level] || 0) > maxRank) return false;
    if (rule.require_stem_for_science && request.is_stem_subject && !v.is_stem) return false;

    if (rule.require_exact_language) {
      const langs = parseJsonArray(v.languages).map((l) => String(l).toLowerCase());
      if (!langs.includes(reqLang)) return false;
    }

    const types = parseJsonArray(v.assistance_types).map((t) => String(t).toLowerCase());
    if (!types.includes('both') && !types.includes(reqType)) return false;

    return true;
  });

  // Rank: same city first -> rating DESC -> completed assignments DESC
  filtered.sort((a, b) => {
    const aCity = String(a.city).trim().toLowerCase() === reqCity ? 1 : 0;
    const bCity = String(b.city).trim().toLowerCase() === reqCity ? 1 : 0;
    if (bCity !== aCity) return bCity - aCity;
    const ratingDiff = Number(b.avg_rating || 0) - Number(a.avg_rating || 0);
    if (ratingDiff !== 0) return ratingDiff;
    return Number(b.completed_count || 0) - Number(a.completed_count || 0);
  });

  return filtered;
}

// Fill up to 3 backup offers for a request (excluding current primary and rejected/withdrawn volunteers)
async function fillBackups(conn, request) {
  const [existingRows] = await conn.query(
    `SELECT volunteer_id, assignment_role, rank_order, status
     FROM request_assignments
     WHERE request_id = ?`,
    [request.id]
  );

  const activeBackups = existingRows.filter(
    (r) => r.assignment_role === 'backup' && ['offered', 'accepted'].includes(r.status)
  );
  const needed = 3 - activeBackups.length;
  if (needed <= 0) return activeBackups.length;

  const excludeIds = existingRows.map((r) => r.volunteer_id);
  const candidates = await findRankedCandidates(conn, request, excludeIds);
  let rank = activeBackups.reduce((max, r) => Math.max(max, r.rank_order), 0);

  let added = 0;
  for (const c of candidates.slice(0, needed)) {
    rank += 1;
    await conn.query(
      `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status)
       VALUES (?, ?, 'backup', ?, 'offered')`,
      [request.id, c.id, rank]
    );
    added += 1;
  }
  return activeBackups.length + added;
}

// Run initial matching when a student creates a new request
async function matchRequest(requestId, actorUserId = null) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [reqRows] = await conn.query(`SELECT * FROM exam_requests WHERE id = ? FOR UPDATE`, [requestId]);
    if (reqRows.length === 0) {
      await conn.rollback();
      return { status: 'not_found' };
    }
    const request = reqRows[0];

    const candidates = await findRankedCandidates(conn, request, []);
    if (candidates.length === 0) {
      await conn.query(
        `UPDATE exam_requests SET status = 'No Volunteer Found', primary_volunteer_id = NULL, needs_admin_attention = 1 WHERE id = ?`,
        [requestId]
      );
      await addTimelineEvent(
        conn,
        requestId,
        'No Volunteer Found',
        'No verified, eligible, available volunteer matched. Admin has been alerted.',
        'error',
        actorUserId
      );
      await createAdminAlert(
        conn,
        requestId,
        'no_volunteer',
        `Request ${request.request_code} (${request.city}, ${request.exam_date} ${request.session_slot}) has no eligible volunteer.`
      );
      await conn.commit();
      return { status: 'No Volunteer Found', primary: null, backups: 0 };
    }

    const primary = candidates[0];
    await conn.query(
      `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status)
       VALUES (?, ?, 'primary', 1, 'offered')`,
      [requestId, primary.id]
    );

    const backups = candidates.slice(1, 4);
    for (let i = 0; i < backups.length; i++) {
      await conn.query(
        `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status)
         VALUES (?, ?, 'backup', ?, 'offered')`,
        [requestId, backups[i].id, i + 1]
      );
    }

    await conn.query(
      `UPDATE exam_requests SET status = 'Offered', primary_volunteer_id = NULL, needs_admin_attention = 0 WHERE id = ?`,
      [requestId]
    );

    await addTimelineEvent(
      conn,
      requestId,
      'Volunteer Offered',
      `Offered to top-ranked volunteer ${primary.full_name} (${backups.length} backup${backups.length === 1 ? '' : 's'} queued).`,
      'active',
      actorUserId
    );

    await conn.commit();
    return { status: 'Offered', primary: primary.full_name, backups: backups.length };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// Promote/recheck backups or find next eligible candidate when primary rejects or withdraws
async function offerNextPrimary(conn, request, reasonLabel, actorUserId = null) {
  // 1. Recheck existing backups in rank order (confirmed 'accepted' backups first, then 'offered')
  const [backupRows] = await conn.query(
    `SELECT ra.*, u.full_name
     FROM request_assignments ra
     JOIN users u ON u.id = ra.volunteer_id
     WHERE ra.request_id = ?
       AND ra.assignment_role = 'backup'
       AND ra.status IN ('accepted', 'offered')
     ORDER BY FIELD(ra.status, 'accepted', 'offered'), ra.rank_order ASC`,
    [request.id]
  );

  for (const bk of backupRows) {
    const check = await isVolunteerEligible(conn, bk.volunteer_id, request, request.id);
    if (!check.ok) {
      await conn.query(
        `UPDATE request_assignments SET status = 'expired', note = ? WHERE id = ?`,
        [`Backup no longer eligible: ${check.reason}`, bk.id]
      );
      continue;
    }

    // Mark old backup row promoted and create a new primary OFFER (backup is confirmed ONLY after accepting as primary)
    await conn.query(
      `UPDATE request_assignments SET status = 'promoted', note = 'Offered as next primary volunteer' WHERE id = ?`,
      [bk.id]
    );
    await conn.query(
      `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status)
       VALUES (?, ?, 'primary', 1, 'offered')`,
      [request.id, bk.volunteer_id]
    );
    await conn.query(
      `UPDATE exam_requests SET status = 'Offered', primary_volunteer_id = NULL WHERE id = ?`,
      [request.id]
    );
    await addTimelineEvent(
      conn,
      request.id,
      'Backup Offered as Primary',
      `${reasonLabel}. Rechecked eligibility and offered to backup volunteer ${bk.full_name} (awaiting acceptance).`,
      'active',
      actorUserId
    );
    await fillBackups(conn, request);
    return { offered: true, volunteer: bk.full_name };
  }

  // 2. No usable backups left — search remaining eligible candidates not yet tried
  const [triedRows] = await conn.query(
    `SELECT volunteer_id FROM request_assignments WHERE request_id = ?`,
    [request.id]
  );
  const excludeIds = triedRows.map((r) => r.volunteer_id);
  const candidates = await findRankedCandidates(conn, request, excludeIds);

  if (candidates.length > 0) {
    const next = candidates[0];
    await conn.query(
      `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status)
       VALUES (?, ?, 'primary', 1, 'offered')`,
      [request.id, next.id]
    );
    await conn.query(
      `UPDATE exam_requests SET status = 'Offered', primary_volunteer_id = NULL WHERE id = ?`,
      [request.id]
    );
    await addTimelineEvent(
      conn,
      request.id,
      'Offered to Next Volunteer',
      `${reasonLabel}. Offered to next eligible volunteer ${next.full_name}.`,
      'active',
      actorUserId
    );
    await fillBackups(conn, request);
    return { offered: true, volunteer: next.full_name };
  }

  // 3. No volunteers or backups remain -> alert Admin
  await conn.query(
    `UPDATE exam_requests SET status = 'No Volunteer Found', primary_volunteer_id = NULL, needs_admin_attention = 1 WHERE id = ?`,
    [request.id]
  );
  await addTimelineEvent(
    conn,
    request.id,
    'No Backup Remaining',
    `${reasonLabel}. No eligible volunteers or backups remain; Admin alerted.`,
    'error',
    actorUserId
  );
  await createAdminAlert(
    conn,
    request.id,
    'backup_exhausted',
    `Request ${request.request_code} (${request.city}, ${request.exam_date} ${request.session_slot}) has no remaining backups after ${reasonLabel.toLowerCase()}.`
  );
  return { offered: false, volunteer: null };
}

// Handle when a volunteer removes availability for a date/session
async function handleAvailabilityRemoved(volunteerId, dateStr, sessionSlot) {
  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();

    // Find active assignments for this volunteer on that date/session
    const [affected] = await conn.query(
      `SELECT ra.*, er.request_code, er.city, er.exam_date, er.session_slot,
              er.exam_language, er.education_level, er.assistance_type, er.is_stem_subject,
              u.full_name
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       JOIN users u ON u.id = ra.volunteer_id
       WHERE ra.volunteer_id = ?
         AND er.exam_date = ?
         AND er.session_slot = ?
         AND er.status IN ('Pending', 'Offered', 'Accepted')
         AND ra.status IN ('offered', 'accepted')`,
      [volunteerId, dateStr, sessionSlot]
    );

    for (const row of affected) {
      await conn.query(
        `UPDATE request_assignments SET status = 'withdrawn', note = 'Availability removed by volunteer', responded_at = NOW() WHERE id = ?`,
        [row.id]
      );
      if (row.assignment_role === 'primary') {
        await addTimelineEvent(
          conn,
          row.request_id,
          'Volunteer Unavailable',
          `${row.full_name} removed availability for ${dateStr} (${sessionSlot}).`,
          'warning',
          volunteerId
        );
        const request = {
          id: row.request_id,
          request_code: row.request_code,
          city: row.city,
          exam_date: row.exam_date,
          session_slot: row.session_slot,
          exam_language: row.exam_language,
          education_level: row.education_level,
          assistance_type: row.assistance_type,
          is_stem_subject: row.is_stem_subject
        };
        await offerNextPrimary(conn, request, `${row.full_name} became unavailable`, volunteerId);
      }
    }

    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// When Admin approves a volunteer, automatically re-run matching for open unmatched requests
// and top up backups on Offered/Accepted requests (up to 3 backups).
async function recheckOpenRequestsAfterApproval(volunteerId, adminId = null) {
  const conn = await db.getConnection();
  let matchedCount = 0;
  let backupCount = 0;
  try {
    await conn.beginTransaction();

    const [openReqs] = await conn.query(
      `SELECT * FROM exam_requests
       WHERE status IN ('No Volunteer Found', 'Pending', 'Offered', 'Accepted')
       ORDER BY FIELD(status, 'No Volunteer Found', 'Pending', 'Offered', 'Accepted'), exam_date ASC`
    );

    for (const request of openReqs) {
      if (request.status === 'No Volunteer Found' || request.status === 'Pending') {
        const check = await isVolunteerEligible(conn, volunteerId, request, request.id);
        if (!check.ok) continue;

        const [already] = await conn.query(
          `SELECT id FROM request_assignments WHERE request_id = ? AND volunteer_id = ? AND status IN ('offered', 'accepted') LIMIT 1`,
          [request.id, volunteerId]
        );
        if (already.length > 0) continue;

        await conn.query(
          `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status, note)
           VALUES (?, ?, 'primary', 1, 'offered', 'Matched after Admin verification')`,
          [request.id, volunteerId]
        );
        await conn.query(
          `UPDATE exam_requests SET status = 'Offered', primary_volunteer_id = NULL, needs_admin_attention = 0 WHERE id = ?`,
          [request.id]
        );
        await conn.query(`UPDATE admin_alerts SET is_resolved = 1 WHERE request_id = ?`, [request.id]);
        await addTimelineEvent(
          conn,
          request.id,
          'Volunteer Matched',
          `Newly verified volunteer ${check.volunteer.full_name} matched and offered this request.`,
          'active',
          adminId
        );
        matchedCount += 1;
      } else {
        const before = await conn.query(
          `SELECT COUNT(*) AS cnt FROM request_assignments WHERE request_id = ? AND assignment_role = 'backup' AND status IN ('offered', 'accepted')`,
          [request.id]
        );
        const beforeCnt = before[0][0].cnt;
        if (beforeCnt < 3) {
          const afterCnt = await fillBackups(conn, request);
          if (afterCnt > beforeCnt) backupCount += (afterCnt - beforeCnt);
        }
      }
    }

    await conn.commit();
    return { matchedCount, backupCount };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

// When Admin rejects a volunteer, expire any active offers/assignments and offer to next eligible backup/volunteer
async function revokeVolunteerAssignmentsOnRejection(volunteerId, reason, adminId = null) {
  const conn = await db.getConnection();
  let impactedCount = 0;
  try {
    await conn.beginTransaction();

    const [activeRows] = await conn.query(
      `SELECT ra.*, er.request_code, er.city, er.exam_date, er.session_slot,
              er.exam_language, er.education_level, er.assistance_type, er.is_stem_subject,
              u.full_name
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       JOIN users u ON u.id = ra.volunteer_id
       WHERE ra.volunteer_id = ?
         AND ra.status IN ('offered', 'accepted')
         AND er.status IN ('Pending', 'Offered', 'Accepted')`,
      [volunteerId]
    );

    for (const row of activeRows) {
      impactedCount += 1;
      await conn.query(
        `UPDATE request_assignments SET status = 'expired', note = ?, responded_at = NOW() WHERE id = ?`,
        [`Volunteer verification rejected: ${reason}`, row.id]
      );

      const request = {
        id: row.request_id,
        request_code: row.request_code,
        city: row.city,
        exam_date: row.exam_date,
        session_slot: row.session_slot,
        exam_language: row.exam_language,
        education_level: row.education_level,
        assistance_type: row.assistance_type,
        is_stem_subject: row.is_stem_subject
      };

      if (row.assignment_role === 'primary') {
        await addTimelineEvent(
          conn,
          row.request_id,
          'Volunteer Unverified',
          `${row.full_name}'s verification was rejected by Admin. Re-matching request.`,
          'warning',
          adminId
        );
        await offerNextPrimary(conn, request, `${row.full_name} was rejected during verification`, adminId);
      } else {
        await fillBackups(conn, request);
      }
    }

    await conn.commit();
    return { impactedCount };
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = {
  QUAL_RANK,
  parseJsonArray,
  addTimelineEvent,
  createAdminAlert,
  isVolunteerEligible,
  findRankedCandidates,
  fillBackups,
  matchRequest,
  offerNextPrimary,
  handleAvailabilityRemoved,
  recheckOpenRequestsAfterApproval,
  revokeVolunteerAssignmentsOnRejection
};
