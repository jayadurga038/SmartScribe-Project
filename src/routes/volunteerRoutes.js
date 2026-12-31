// Volunteer API routes: dashboard, profile + private proof upload, availability, accept/reject/withdraw
const express = require('express');
const path = require('path');
const fs = require('fs');
const db = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { uploadProof, uploadsDir } = require('../middleware/upload');
const {
  parseJsonArray,
  addTimelineEvent,
  fillBackups,
  offerNextPrimary,
  handleAvailabilityRemoved
} = require('../services/matchingService');

const router = express.Router();
router.use(requireRole('volunteer'));

// GET /api/volunteer/dashboard — offers, upcoming assignments, summary counts
router.get('/dashboard', async (req, res) => {
  try {
    const volId = req.session.user.id;

    const [profileRows] = await db.query(
      `SELECT vp.*, u.city, u.full_name
       FROM volunteer_profiles vp
       JOIN users u ON u.id = vp.user_id
       WHERE vp.user_id = ? LIMIT 1`,
      [volId]
    );
    const profile = profileRows[0] || { verification_status: 'pending', completed_count: 0, avg_rating: 0 };

    // Pending offers (primary or backup)
    const [offers] = await db.query(
      `SELECT ra.id AS assignment_id, ra.assignment_role, ra.rank_order, ra.status AS assignment_status,
              er.id AS request_id, er.request_code, er.exam_name, er.subject, er.exam_date, er.session_slot,
              er.city, er.exam_centre, er.exam_language, er.education_level, er.assistance_type, er.status AS request_status,
              su.full_name AS student_name
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       JOIN users su ON su.id = er.student_id
       WHERE ra.volunteer_id = ?
         AND ra.status = 'offered'
         AND er.status IN ('Offered', 'Accepted')
       ORDER BY er.exam_date ASC, ra.assignment_role ASC`,
      [volId]
    );

    // Upcoming accepted assignments (show student contact ONLY for accepted primary assignments)
    const [upcoming] = await db.query(
      `SELECT ra.id AS assignment_id, ra.assignment_role, ra.rank_order, ra.status AS assignment_status,
              er.id AS request_id, er.request_code, er.exam_name, er.subject, er.exam_date, er.session_slot,
              er.city, er.exam_centre, er.exam_language, er.assistance_type, er.status AS request_status,
              su.full_name AS student_name,
              CASE WHEN ra.assignment_role = 'primary' AND ra.status = 'accepted' THEN su.email ELSE NULL END AS student_email,
              CASE WHEN ra.assignment_role = 'primary' AND ra.status = 'accepted' THEN su.phone ELSE NULL END AS student_phone
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       JOIN users su ON su.id = er.student_id
       WHERE ra.volunteer_id = ?
         AND ra.status = 'accepted'
         AND er.status IN ('Offered', 'Accepted')
       ORDER BY er.exam_date ASC`,
      [volId]
    );

    res.json({
      profile: {
        full_name: profile.full_name || req.session.user.full_name,
        city: profile.city || req.session.user.city,
        verification_status: profile.verification_status,
        rejection_reason: profile.rejection_reason || null,
        completed_count: Number(profile.completed_count || 0),
        avg_rating: Number(profile.avg_rating || 0)
      },
      summary: {
        offers: offers.length,
        upcoming: upcoming.length,
        completed: Number(profile.completed_count || 0)
      },
      offers,
      upcoming
    });
  } catch (err) {
    console.error('Volunteer dashboard error:', err.message);
    res.status(500).json({ error: 'Unable to load dashboard.' });
  }
});

// GET /api/volunteer/profile
router.get('/profile', async (req, res) => {
  try {
    const volId = req.session.user.id;
    const [rows] = await db.query(
      `SELECT u.full_name, u.email, u.phone, u.city,
              vp.qualification_level, vp.qualification_label, vp.is_stem,
              vp.languages, vp.assistance_types, vp.preferred_sessions,
              vp.proof_filename, vp.proof_original_name, vp.proof_size_bytes,
              vp.verification_status, vp.verified_at, vp.rejection_reason
       FROM users u
       JOIN volunteer_profiles vp ON vp.user_id = u.id
       WHERE u.id = ? LIMIT 1`,
      [volId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Profile not found.' });
    const p = rows[0];
    res.json({
      profile: {
        ...p,
        languages: parseJsonArray(p.languages),
        assistance_types: parseJsonArray(p.assistance_types),
        preferred_sessions: parseJsonArray(p.preferred_sessions)
      }
    });
  } catch (err) {
    console.error('Get volunteer profile error:', err.message);
    res.status(500).json({ error: 'Unable to load profile.' });
  }
});

// POST /api/volunteer/profile — update profile & optionally upload PDF/JPG/PNG proof (max 2 MB)
router.post('/profile', uploadProof.single('proof_file'), async (req, res) => {
  try {
    const volId = req.session.user.id;
    const qualificationLevel = String(req.body.qualification_level || '').trim().toLowerCase();
    const qualificationLabel = String(req.body.qualification_label || '').trim().slice(0, 120);
    const city = String(req.body.city || '').trim();
    const isStem = req.body.is_stem === 'true' || req.body.is_stem === '1' || req.body.is_stem === 'on' ? 1 : 0;

    let languages = [];
    let assistanceTypes = [];
    try {
      languages = typeof req.body.languages === 'string' ? JSON.parse(req.body.languages) : (req.body.languages || []);
      assistanceTypes = typeof req.body.assistance_types === 'string' ? JSON.parse(req.body.assistance_types) : (req.body.assistance_types || []);
    } catch {
      return res.status(400).json({ error: 'Invalid languages or assistance types format.' });
    }

    if (!['higher_secondary', 'graduate', 'postgraduate'].includes(qualificationLevel)) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Please select a valid highest qualification.' });
    }
    if (city.length < 2) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Please enter your primary city.' });
    }
    if (!Array.isArray(languages) || languages.length === 0) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Please select at least one language.' });
    }
    if (!Array.isArray(assistanceTypes) || assistanceTypes.length === 0) {
      if (req.file) fs.unlink(req.file.path, () => {});
      return res.status(400).json({ error: 'Please select at least one assistance type.' });
    }

    await db.query(`UPDATE users SET city = ? WHERE id = ?`, [city, volId]);
    req.session.user.city = city;

    if (req.file) {
      // Remove previous proof file if present
      const [oldRows] = await db.query(`SELECT proof_filename FROM volunteer_profiles WHERE user_id = ?`, [volId]);
      if (oldRows[0] && oldRows[0].proof_filename && !oldRows[0].proof_filename.startsWith('seed_')) {
        fs.unlink(path.join(uploadsDir, oldRows[0].proof_filename), () => {});
      }

      // Uploading a new proof sets status back to 'pending' for admin verification
      await db.query(
        `UPDATE volunteer_profiles
         SET qualification_level = ?, qualification_label = ?, is_stem = ?,
             languages = ?, assistance_types = ?,
             proof_filename = ?, proof_original_name = ?, proof_mime_type = ?, proof_size_bytes = ?,
             verification_status = 'pending', rejection_reason = NULL
         WHERE user_id = ?`,
        [
          qualificationLevel,
          qualificationLabel,
          isStem,
          JSON.stringify(languages),
          JSON.stringify(assistanceTypes),
          req.file.filename,
          req.file.originalname,
          req.file.mimetype,
          req.file.size,
          volId
        ]
      );
    } else {
      await db.query(
        `UPDATE volunteer_profiles
         SET qualification_level = ?, qualification_label = ?, is_stem = ?,
             languages = ?, assistance_types = ?
         WHERE user_id = ?`,
        [
          qualificationLevel,
          qualificationLabel,
          isStem,
          JSON.stringify(languages),
          JSON.stringify(assistanceTypes),
          volId
        ]
      );
    }

    res.json({
      message: req.file
        ? 'Profile and proof uploaded! Your document is now pending Admin verification.'
        : 'Profile saved successfully.'
    });
  } catch (err) {
    console.error('Save volunteer profile error:', err.message);
    res.status(500).json({ error: 'Unable to save profile.' });
  }
});

// GET /api/volunteer/proof — private download/view of the volunteer's OWN proof file
router.get('/proof', async (req, res) => {
  try {
    const [rows] = await db.query(
      `SELECT proof_filename, proof_original_name, proof_mime_type FROM volunteer_profiles WHERE user_id = ? LIMIT 1`,
      [req.session.user.id]
    );
    if (!rows[0] || !rows[0].proof_filename) {
      return res.status(404).json({ error: 'No proof file uploaded.' });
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
    console.error('View proof error:', err.message);
    res.status(500).json({ error: 'Unable to open proof file.' });
  }
});

// GET /api/volunteer/availability
router.get('/availability', async (req, res) => {
  try {
    const volId = req.session.user.id;
    const [slots] = await db.query(
      `SELECT available_date, session_slot FROM volunteer_availability WHERE volunteer_id = ? ORDER BY available_date ASC`,
      [volId]
    );
    const [assignedDates] = await db.query(
      `SELECT DISTINCT er.exam_date, er.session_slot
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       WHERE ra.volunteer_id = ? AND ra.status = 'accepted' AND er.status IN ('Offered', 'Accepted')`,
      [volId]
    );
    const [profRows] = await db.query(
      `SELECT preferred_sessions FROM volunteer_profiles WHERE user_id = ? LIMIT 1`,
      [volId]
    );
    res.json({
      slots,
      assignedDates,
      preferred_sessions: profRows[0] ? parseJsonArray(profRows[0].preferred_sessions) : ['morning', 'afternoon']
    });
  } catch (err) {
    console.error('Get availability error:', err.message);
    res.status(500).json({ error: 'Unable to load availability.' });
  }
});

// POST /api/volunteer/availability — save full list of { available_date, session_slot }
router.post('/availability', async (req, res) => {
  try {
    const volId = req.session.user.id;
    const incomingSlots = Array.isArray(req.body.slots) ? req.body.slots : [];
    const preferredSessions = Array.isArray(req.body.preferred_sessions) ? req.body.preferred_sessions : ['morning', 'afternoon'];

    const cleanSlots = [];
    const seen = new Set();
    for (const s of incomingSlots) {
      const dt = String(s.available_date || '').trim();
      const slot = String(s.session_slot || '').trim().toLowerCase();
      if (/^\d{4}-\d{2}-\d{2}$/.test(dt) && ['morning', 'afternoon', 'evening'].includes(slot)) {
        const key = `${dt}|${slot}`;
        if (!seen.has(key)) {
          seen.add(key);
          cleanSlots.push({ available_date: dt, session_slot: slot });
        }
      }
    }

    // Find removed slots so we can trigger backup recheck if volunteer became unavailable
    const [oldSlots] = await db.query(
      `SELECT available_date, session_slot FROM volunteer_availability WHERE volunteer_id = ?`,
      [volId]
    );
    const removedSlots = oldSlots.filter((o) => !seen.has(`${o.available_date}|${o.session_slot}`));

    await db.query(`DELETE FROM volunteer_availability WHERE volunteer_id = ?`, [volId]);
    for (const s of cleanSlots) {
      await db.query(
        `INSERT INTO volunteer_availability (volunteer_id, available_date, session_slot) VALUES (?, ?, ?)`,
        [volId, s.available_date, s.session_slot]
      );
    }

    await db.query(
      `UPDATE volunteer_profiles SET preferred_sessions = ? WHERE user_id = ?`,
      [JSON.stringify(preferredSessions), volId]
    );

    // Recheck backups for any requests affected by removed availability
    for (const rem of removedSlots) {
      await handleAvailabilityRemoved(volId, rem.available_date, rem.session_slot);
    }

    res.json({
      message: removedSlots.length > 0
        ? `Availability saved. ${removedSlots.length} removed slot(s) checked against active assignments.`
        : 'Availability saved successfully.',
      count: cleanSlots.length
    });
  } catch (err) {
    console.error('Save availability error:', err.message);
    res.status(500).json({ error: 'Unable to save availability.' });
  }
});

// POST /api/volunteer/assignments/:id/accept
router.post('/assignments/:id/accept', async (req, res) => {
  const conn = await db.getConnection();
  try {
    const assignmentId = parseInt(req.params.id, 10);
    const volId = req.session.user.id;
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT ra.*, er.request_code, er.exam_date, er.session_slot, er.status AS request_status, er.city,
              er.exam_language, er.education_level, er.assistance_type, er.is_stem_subject,
              u.full_name
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       JOIN users u ON u.id = ra.volunteer_id
       WHERE ra.id = ? AND ra.volunteer_id = ? FOR UPDATE`,
      [assignmentId, volId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Offer not found.' });
    }
    const row = rows[0];
    if (row.status !== 'offered') {
      await conn.rollback();
      return res.status(400).json({ error: 'This offer is no longer pending.' });
    }

    // Double-booking guard on accept
    const [conflicts] = await conn.query(
      `SELECT er.request_code
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       WHERE ra.volunteer_id = ?
         AND er.exam_date = ?
         AND er.session_slot = ?
         AND ra.status = 'accepted'
         AND er.status IN ('Offered', 'Accepted')
         AND er.id != ?
       LIMIT 1`,
      [volId, row.exam_date, row.session_slot, row.request_id]
    );
    if (conflicts.length > 0) {
      await conn.rollback();
      return res.status(409).json({
        error: `Double booking blocked: you are already confirmed for ${conflicts[0].request_code} on ${row.exam_date} (${row.session_slot}).`
      });
    }

    await conn.query(
      `UPDATE request_assignments SET status = 'accepted', responded_at = NOW() WHERE id = ?`,
      [assignmentId]
    );

    if (row.assignment_role === 'primary') {
      await conn.query(
        `UPDATE exam_requests SET status = 'Accepted', primary_volunteer_id = ?, needs_admin_attention = 0 WHERE id = ?`,
        [volId, row.request_id]
      );
      await addTimelineEvent(
        conn,
        row.request_id,
        'Primary Volunteer Accepted',
        `${row.full_name} accepted the primary assignment.`,
        'done',
        volId
      );
      await fillBackups(conn, {
        id: row.request_id,
        request_code: row.request_code,
        exam_date: row.exam_date,
        session_slot: row.session_slot,
        city: row.city,
        exam_language: row.exam_language,
        education_level: row.education_level,
        assistance_type: row.assistance_type,
        is_stem_subject: row.is_stem_subject
      });
    } else {
      await addTimelineEvent(
        conn,
        row.request_id,
        'Backup Volunteer Confirmed',
        `${row.full_name} accepted as Backup #${row.rank_order} on standby.`,
        'done',
        volId
      );
    }

    await conn.commit();
    res.json({
      message: row.assignment_role === 'primary'
        ? `Accepted ${row.request_code}! Student contact details are now visible.`
        : `Confirmed as Backup #${row.rank_order} for ${row.request_code}.`
    });
  } catch (err) {
    await conn.rollback();
    console.error('Accept offer error:', err.message);
    res.status(500).json({ error: 'Unable to accept offer.' });
  } finally {
    conn.release();
  }
});

// POST /api/volunteer/assignments/:id/reject
router.post('/assignments/:id/reject', async (req, res) => {
  const conn = await db.getConnection();
  try {
    const assignmentId = parseInt(req.params.id, 10);
    const volId = req.session.user.id;
    const reason = String(req.body.reason || 'Schedule conflict').trim().slice(0, 200);
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT ra.*, er.request_code, er.city, er.exam_date, er.session_slot,
              er.exam_language, er.education_level, er.assistance_type, er.is_stem_subject,
              u.full_name
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       JOIN users u ON u.id = ra.volunteer_id
       WHERE ra.id = ? AND ra.volunteer_id = ? FOR UPDATE`,
      [assignmentId, volId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Offer not found.' });
    }
    const row = rows[0];
    if (row.status !== 'offered') {
      await conn.rollback();
      return res.status(400).json({ error: 'This offer is no longer pending.' });
    }

    await conn.query(
      `UPDATE request_assignments SET status = 'rejected', note = ?, responded_at = NOW() WHERE id = ?`,
      [reason, assignmentId]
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
      await offerNextPrimary(conn, request, `${row.full_name} rejected the offer (${reason})`, volId);
    } else {
      await addTimelineEvent(conn, row.request_id, 'Backup Offer Declined', `${row.full_name} declined backup standby.`, 'warning', volId);
      await fillBackups(conn, request);
    }

    await conn.commit();
    res.json({ message: `Offer for ${row.request_code} declined. Matching updated automatically.` });
  } catch (err) {
    await conn.rollback();
    console.error('Reject offer error:', err.message);
    res.status(500).json({ error: 'Unable to reject offer.' });
  } finally {
    conn.release();
  }
});

// POST /api/volunteer/assignments/:id/withdraw
router.post('/assignments/:id/withdraw', async (req, res) => {
  const conn = await db.getConnection();
  try {
    const assignmentId = parseInt(req.params.id, 10);
    const volId = req.session.user.id;
    const reason = String(req.body.reason || 'Personal emergency').trim().slice(0, 200);
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT ra.*, er.request_code, er.city, er.exam_date, er.session_slot,
              er.exam_language, er.education_level, er.assistance_type, er.is_stem_subject,
              u.full_name
       FROM request_assignments ra
       JOIN exam_requests er ON er.id = ra.request_id
       JOIN users u ON u.id = ra.volunteer_id
       WHERE ra.id = ? AND ra.volunteer_id = ? FOR UPDATE`,
      [assignmentId, volId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Assignment not found.' });
    }
    const row = rows[0];
    if (row.status !== 'accepted') {
      await conn.rollback();
      return res.status(400).json({ error: 'Only accepted assignments can be withdrawn.' });
    }

    await conn.query(
      `UPDATE request_assignments SET status = 'withdrawn', note = ?, responded_at = NOW() WHERE id = ?`,
      [reason, assignmentId]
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
      const next = await offerNextPrimary(conn, request, `${row.full_name} withdrew (${reason})`, volId);
      await conn.commit();
      return res.json({
        message: next.offered
          ? `Withdrawn from ${row.request_code}. Backup volunteer ${next.volunteer} has been offered the primary slot.`
          : `Withdrawn from ${row.request_code}. No backups remain — Admin has been alerted.`
      });
    }

    await addTimelineEvent(conn, row.request_id, 'Backup Withdrew', `${row.full_name} withdrew from backup standby (${reason}).`, 'warning', volId);
    await fillBackups(conn, request);
    await conn.commit();
    res.json({ message: `Withdrawn from backup standby for ${row.request_code}.` });
  } catch (err) {
    await conn.rollback();
    console.error('Withdraw error:', err.message);
    res.status(500).json({ error: 'Unable to withdraw right now.' });
  } finally {
    conn.release();
  }
});

module.exports = router;
