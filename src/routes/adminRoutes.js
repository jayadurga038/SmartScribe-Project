// Admin API routes: overview/alerts, volunteer verification + private proof viewing,
// user management, requests & manual assign/reassign, eligibility rules (MAX qualification)
const express = require('express');
const path = require('path');
const fs = require('fs');
const db = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { uploadsDir } = require('../middleware/upload');
const {
  parseJsonArray,
  addTimelineEvent,
  QUAL_RANK,
  recheckOpenRequestsAfterApproval,
  revokeVolunteerAssignmentsOnRejection
} = require('../services/matchingService');

const router = express.Router();
router.use(requireRole('admin'));

// GET /api/admin/overview
router.get('/overview', async (_req, res) => {
  try {
    const [[activeReq]] = await db.query(
      `SELECT COUNT(*) AS cnt FROM exam_requests WHERE status IN ('Pending', 'Offered', 'Accepted', 'No Volunteer Found')`
    );
    const [[pendingVer]] = await db.query(
      `SELECT COUNT(*) AS cnt FROM volunteer_profiles WHERE verification_status = 'pending'`
    );
    const [[urgentUnassigned]] = await db.query(
      `SELECT COUNT(*) AS cnt FROM exam_requests WHERE status = 'No Volunteer Found' OR needs_admin_attention = 1`
    );
    const [[verifiedVols]] = await db.query(
      `SELECT COUNT(*) AS cnt FROM volunteer_profiles vp JOIN users u ON u.id = vp.user_id WHERE vp.verification_status = 'verified' AND u.is_active = 1`
    );

    const [alerts] = await db.query(
      `SELECT a.*, er.request_code, er.city, er.exam_date, er.session_slot
       FROM admin_alerts a
       LEFT JOIN exam_requests er ON er.id = a.request_id
       WHERE a.is_resolved = 0
       ORDER BY a.created_at DESC
       LIMIT 10`
    );

    const [attentionRequests] = await db.query(
      `SELECT er.*, su.full_name AS student_name
       FROM exam_requests er
       JOIN users su ON su.id = er.student_id
       WHERE er.status IN ('No Volunteer Found', 'Pending', 'Offered') OR er.needs_admin_attention = 1
       ORDER BY er.needs_admin_attention DESC, er.exam_date ASC
       LIMIT 10`
    );

    res.json({
      metrics: {
        active_requests: activeReq.cnt,
        pending_verifications: pendingVer.cnt,
        urgent_unassigned: urgentUnassigned.cnt,
        verified_volunteers: verifiedVols.cnt
      },
      alerts,
      attentionRequests
    });
  } catch (err) {
    console.error('Admin overview error:', err.message);
    res.status(500).json({ error: 'Unable to load admin overview.' });
  }
});

// GET /api/admin/verifications?status=all|pending|verified|rejected
router.get('/verifications', async (req, res) => {
  try {
    const statusFilter = String(req.query.status || 'all').trim().toLowerCase();
    const validStatuses = ['pending', 'verified', 'rejected'];

    let whereSql = `WHERE u.role = 'volunteer'`;
    const params = [];
    if (validStatuses.includes(statusFilter)) {
      whereSql += ` AND vp.verification_status = ?`;
      params.push(statusFilter);
    }

    const [rows] = await db.query(
      `SELECT u.id AS user_id, u.public_id, u.full_name, u.email, u.phone, u.city, u.is_active, u.created_at,
              vp.qualification_level, vp.qualification_label, vp.is_stem,
              vp.languages, vp.assistance_types,
              vp.proof_filename, vp.proof_original_name, vp.proof_size_bytes,
              vp.verification_status, vp.verified_at, vp.rejection_reason,
              vp.avg_rating, vp.completed_count
       FROM users u
       JOIN volunteer_profiles vp ON vp.user_id = u.id
       ${whereSql}
       ORDER BY FIELD(vp.verification_status, 'pending', 'rejected', 'verified'), vp.updated_at DESC`,
      params
    );

    const [countRows] = await db.query(
      `SELECT vp.verification_status, COUNT(*) AS cnt
       FROM volunteer_profiles vp
       JOIN users u ON u.id = vp.user_id
       WHERE u.role = 'volunteer'
       GROUP BY vp.verification_status`
    );
    const counts = { all: 0, pending: 0, verified: 0, rejected: 0 };
    for (const c of countRows) {
      if (Object.prototype.hasOwnProperty.call(counts, c.verification_status)) {
        counts[c.verification_status] = c.cnt;
      }
      counts.all += c.cnt;
    }

    const volunteers = rows.map((r) => ({
      ...r,
      languages: parseJsonArray(r.languages),
      assistance_types: parseJsonArray(r.assistance_types)
    }));

    res.json({
      volunteers,
      // Keep `pending` alias for backward compatibility
      pending: volunteers.filter((v) => v.verification_status === 'pending'),
      counts
    });
  } catch (err) {
    console.error('Get verifications error:', err.message);
    res.status(500).json({ error: 'Unable to load volunteer verifications.' });
  }
});

// GET /api/admin/volunteers/:id/proof — private proof file viewer (Admin only)
router.get('/volunteers/:id/proof', async (req, res) => {
  try {
    const volId = parseInt(req.params.id, 10);
    const [rows] = await db.query(
      `SELECT proof_filename, proof_mime_type FROM volunteer_profiles WHERE user_id = ? LIMIT 1`,
      [volId]
    );
    if (!rows[0] || !rows[0].proof_filename) {
      return res.status(404).json({ error: 'No proof document uploaded.' });
    }
    const safeName = path.basename(rows[0].proof_filename);
    const filePath = path.join(uploadsDir, safeName);
    if (!fs.existsSync(filePath)) {
      return res.status(404).json({ error: 'Proof file not found on server.' });
    }
    res.setHeader('Content-Type', rows[0].proof_mime_type || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename="${safeName}"`);
    res.sendFile(filePath);
  } catch (err) {
    console.error('Admin proof view error:', err.message);
    res.status(500).json({ error: 'Unable to open proof document.' });
  }
});

// POST /api/admin/verifications/:id/approve
router.post('/verifications/:id/approve', async (req, res) => {
  try {
    const volId = parseInt(req.params.id, 10);
    const [exists] = await db.query(
      `SELECT u.full_name FROM users u JOIN volunteer_profiles vp ON vp.user_id = u.id WHERE u.id = ? AND u.role = 'volunteer'`,
      [volId]
    );
    if (exists.length === 0) return res.status(404).json({ error: 'Volunteer not found.' });

    await db.query(
      `UPDATE volunteer_profiles
       SET verification_status = 'verified', verified_by = ?, verified_at = NOW(), rejection_reason = NULL
       WHERE user_id = ?`,
      [req.session.user.id, volId]
    );

    const matchInfo = await recheckOpenRequestsAfterApproval(volId, req.session.user.id);
    const extra = matchInfo.matchedCount > 0 || matchInfo.backupCount > 0
      ? ` Auto-matched ${matchInfo.matchedCount} request(s) and added ${matchInfo.backupCount} backup offer(s).`
      : '';

    res.json({
      message: `${exists[0].full_name} is now Verified.${extra}`,
      status: 'Verified',
      ...matchInfo
    });
  } catch (err) {
    console.error('Approve error:', err.message);
    res.status(500).json({ error: 'Unable to approve volunteer.' });
  }
});

// POST /api/admin/verifications/:id/reject
router.post('/verifications/:id/reject', async (req, res) => {
  try {
    const volId = parseInt(req.params.id, 10);
    const reason = String(req.body.reason || '').trim().slice(0, 250);
    if (!reason) {
      return res.status(400).json({ error: 'Please provide a reason for rejecting this certificate.' });
    }

    const [exists] = await db.query(
      `SELECT u.full_name FROM users u JOIN volunteer_profiles vp ON vp.user_id = u.id WHERE u.id = ? AND u.role = 'volunteer'`,
      [volId]
    );
    if (exists.length === 0) return res.status(404).json({ error: 'Volunteer not found.' });

    await db.query(
      `UPDATE volunteer_profiles
       SET verification_status = 'rejected', rejection_reason = ?, verified_by = ?, verified_at = NOW()
       WHERE user_id = ?`,
      [reason, req.session.user.id, volId]
    );

    const revokeInfo = await revokeVolunteerAssignmentsOnRejection(volId, reason, req.session.user.id);
    const extra = revokeInfo.impactedCount > 0
      ? ` ${revokeInfo.impactedCount} active offer/assignment(s) were automatically re-matched.`
      : '';

    res.json({
      message: `${exists[0].full_name} marked as Rejected.${extra}`,
      status: 'Rejected',
      ...revokeInfo
    });
  } catch (err) {
    console.error('Reject verification error:', err.message);
    res.status(500).json({ error: 'Unable to reject volunteer.' });
  }
});

// GET /api/admin/users
router.get('/users', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const city = String(req.query.city || '').trim().toLowerCase();

    const [students] = await db.query(
      `SELECT id, public_id, full_name, email, phone, city, education_level, is_active, created_at
       FROM users WHERE role = 'student' ORDER BY id ASC`
    );

    const [volunteers] = await db.query(
      `SELECT u.id, u.public_id, u.full_name, u.email, u.phone, u.city, u.is_active,
              vp.qualification_level, vp.qualification_label, vp.languages, vp.verification_status,
              vp.avg_rating, vp.completed_count
       FROM users u
       JOIN volunteer_profiles vp ON vp.user_id = u.id
       WHERE u.role = 'volunteer'
       ORDER BY u.id ASC`
    );

    const matchFilter = (row) => {
      if (city && city !== 'all' && String(row.city).toLowerCase() !== city) return false;
      if (q) {
        const hay = `${row.full_name} ${row.public_id} ${row.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    };

    const cities = Array.from(new Set([...students, ...volunteers].map((r) => r.city))).sort();

    res.json({
      students: students.filter(matchFilter),
      volunteers: volunteers.filter(matchFilter).map((v) => ({
        ...v,
        languages: parseJsonArray(v.languages)
      })),
      cities
    });
  } catch (err) {
    console.error('Admin users error:', err.message);
    res.status(500).json({ error: 'Unable to load users.' });
  }
});

// POST /api/admin/users/:id/toggle-active
router.post('/users/:id/toggle-active', async (req, res) => {
  try {
    const userId = parseInt(req.params.id, 10);
    if (userId === req.session.user.id) {
      return res.status(400).json({ error: 'You cannot deactivate your own admin account.' });
    }
    const [rows] = await db.query(`SELECT is_active, full_name FROM users WHERE id = ? AND role != 'admin'`, [userId]);
    if (rows.length === 0) return res.status(404).json({ error: 'User not found.' });
    const nextState = rows[0].is_active ? 0 : 1;
    await db.query(`UPDATE users SET is_active = ? WHERE id = ?`, [nextState, userId]);
    res.json({
      message: `${rows[0].full_name} is now ${nextState ? 'active' : 'deactivated'}.`,
      is_active: nextState
    });
  } catch (err) {
    console.error('Toggle active error:', err.message);
    res.status(500).json({ error: 'Unable to update user status.' });
  }
});

// GET /api/admin/requests — all requests + verified volunteers for manual assignment dropdown
router.get('/requests', async (_req, res) => {
  try {
    const [requests] = await db.query(
      `SELECT er.*, su.full_name AS student_name,
              pv.full_name AS primary_volunteer_name,
              (SELECT bu.full_name FROM request_assignments ba
               JOIN users bu ON bu.id = ba.volunteer_id
               WHERE ba.request_id = er.id AND ba.assignment_role = 'backup' AND ba.status IN ('accepted', 'offered')
               ORDER BY FIELD(ba.status, 'accepted', 'offered'), ba.rank_order ASC LIMIT 1) AS backup_volunteer_name
       FROM exam_requests er
       JOIN users su ON su.id = er.student_id
       LEFT JOIN users pv ON pv.id = er.primary_volunteer_id
       ORDER BY er.needs_admin_attention DESC, er.created_at DESC`
    );

    const [volunteers] = await db.query(
      `SELECT u.id, u.full_name, u.city, vp.qualification_level, vp.qualification_label, vp.verification_status, vp.avg_rating, vp.completed_count
       FROM users u
       JOIN volunteer_profiles vp ON vp.user_id = u.id
       WHERE u.role = 'volunteer' AND u.is_active = 1 AND vp.verification_status = 'verified'
       ORDER BY u.full_name ASC`
    );

    res.json({ requests, volunteers });
  } catch (err) {
    console.error('Admin requests error:', err.message);
    res.status(500).json({ error: 'Unable to load requests.' });
  }
});

// POST /api/admin/requests/:id/assign — manual assign / reassign primary & optional backup
router.post('/requests/:id/assign', async (req, res) => {
  const conn = await db.getConnection();
  try {
    const requestId = parseInt(req.params.id, 10);
    const primaryVolId = parseInt(req.body.primary_volunteer_id, 10);
    const backupVolId = req.body.backup_volunteer_id ? parseInt(req.body.backup_volunteer_id, 10) : null;

    if (Number.isNaN(primaryVolId)) {
      return res.status(400).json({ error: 'Please select a primary volunteer.' });
    }
    if (backupVolId && backupVolId === primaryVolId) {
      return res.status(400).json({ error: 'Backup volunteer must be different from the primary volunteer.' });
    }

    await conn.beginTransaction();
    const [reqRows] = await conn.query(`SELECT * FROM exam_requests WHERE id = ? FOR UPDATE`, [requestId]);
    if (reqRows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Request not found.' });
    }
    const request = reqRows[0];

    const [pRows] = await conn.query(
      `SELECT u.full_name, vp.qualification_level, vp.verification_status
       FROM users u JOIN volunteer_profiles vp ON vp.user_id = u.id
       WHERE u.id = ? AND u.role = 'volunteer' AND u.is_active = 1`,
      [primaryVolId]
    );
    if (pRows.length === 0) {
      await conn.rollback();
      return res.status(400).json({ error: 'Selected primary volunteer is not available.' });
    }

    // Expire previous active primary offers/assignments
    await conn.query(
      `UPDATE request_assignments SET status = 'expired', note = 'Reassigned by Admin'
       WHERE request_id = ? AND assignment_role = 'primary' AND status IN ('offered', 'accepted')`,
      [requestId]
    );

    await conn.query(
      `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status, note)
       VALUES (?, ?, 'primary', 1, 'offered', 'Manually assigned by Admin')`,
      [requestId, primaryVolId]
    );

    if (backupVolId) {
      await conn.query(
        `UPDATE request_assignments SET status = 'expired', note = 'Backup reassigned by Admin'
         WHERE request_id = ? AND assignment_role = 'backup' AND status IN ('offered', 'accepted')`,
        [requestId]
      );
      await conn.query(
        `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status, note)
         VALUES (?, ?, 'backup', 1, 'offered', 'Manually assigned by Admin')`,
        [requestId, backupVolId]
      );
    }

    await conn.query(
      `UPDATE exam_requests SET status = 'Offered', primary_volunteer_id = NULL, needs_admin_attention = 0 WHERE id = ?`,
      [requestId]
    );
    await conn.query(
      `UPDATE admin_alerts SET is_resolved = 1 WHERE request_id = ?`,
      [requestId]
    );

    await addTimelineEvent(
      conn,
      requestId,
      'Manually Assigned by Admin',
      `Offered to ${pRows[0].full_name} by Admin Desk.`,
      'active',
      req.session.user.id
    );

    await conn.commit();
    res.json({ message: `Request ${request.request_code} offered to ${pRows[0].full_name}.` });
  } catch (err) {
    await conn.rollback();
    console.error('Admin assign error:', err.message);
    res.status(500).json({ error: 'Unable to assign volunteer.' });
  } finally {
    conn.release();
  }
});

// GET /api/admin/eligibility-rules
router.get('/eligibility-rules', async (_req, res) => {
  try {
    const [rules] = await db.query(
      `SELECT student_level, max_volunteer_qualification, require_verified_proof,
              require_exact_language, require_stem_for_science, updated_at
       FROM eligibility_rules
       ORDER BY FIELD(student_level, 'secondary', 'higher_secondary', 'undergraduate', 'postgraduate')`
    );
    res.json({ rules });
  } catch (err) {
    console.error('Get rules error:', err.message);
    res.status(500).json({ error: 'Unable to load eligibility rules.' });
  }
});

// POST /api/admin/eligibility-rules
router.post('/eligibility-rules', async (req, res) => {
  try {
    const rules = Array.isArray(req.body.rules) ? req.body.rules : [];
    const reqProof = req.body.require_verified_proof ? 1 : 0;
    const reqLang = req.body.require_exact_language ? 1 : 0;
    const reqStem = req.body.require_stem_for_science ? 1 : 0;

    for (const r of rules) {
      if (!['secondary', 'higher_secondary', 'undergraduate', 'postgraduate'].includes(r.student_level)) continue;
      if (!Object.prototype.hasOwnProperty.call(QUAL_RANK, r.max_volunteer_qualification)) continue;

      await db.query(
        `UPDATE eligibility_rules
         SET max_volunteer_qualification = ?,
             require_verified_proof = ?,
             require_exact_language = ?,
             require_stem_for_science = ?,
             updated_by = ?
         WHERE student_level = ?`,
        [r.max_volunteer_qualification, reqProof, reqLang, reqStem, req.session.user.id, r.student_level]
      );
    }

    res.json({ message: 'Eligibility rules (Maximum Volunteer Qualification) saved successfully.' });
  } catch (err) {
    console.error('Save rules error:', err.message);
    res.status(500).json({ error: 'Unable to save eligibility rules.' });
  }
});

module.exports = router;
