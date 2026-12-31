// Student API routes: dashboard, create/cancel requests, details, confirm completion, feedback
const express = require('express');
const db = require('../config/db');
const { requireRole } = require('../middleware/auth');
const { matchRequest, addTimelineEvent, parseJsonArray } = require('../services/matchingService');

const router = express.Router();
router.use(requireRole('student'));

// Generate sequential Request ID: SS-2027-0001, SS-2027-0002, ...
async function generateRequestCode() {
  const year = 2027;
  const [rows] = await db.query(
    `SELECT request_code FROM exam_requests WHERE request_code LIKE ? ORDER BY id DESC LIMIT 1`,
    [`SS-${year}-%`]
  );
  let nextNum = 1;
  if (rows.length > 0) {
    const parts = rows[0].request_code.split('-');
    const last = parseInt(parts[2], 10);
    if (!Number.isNaN(last)) nextNum = last + 1;
  }
  return `SS-${year}-${String(nextNum).padStart(4, '0')}`;
}

function getTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// GET /api/student/requests — list student's requests with summary counts
router.get('/requests', async (req, res) => {
  try {
    const studentId = req.session.user.id;
    const [requests] = await db.query(
      `SELECT er.*,
              pv.full_name AS volunteer_name,
              pv.city AS volunteer_city,
              (SELECT bu.full_name FROM request_assignments ba
               JOIN users bu ON bu.id = ba.volunteer_id
               WHERE ba.request_id = er.id AND ba.assignment_role = 'backup' AND ba.status = 'accepted'
               ORDER BY ba.rank_order ASC LIMIT 1) AS backup_name,
              (SELECT COUNT(*) FROM request_assignments ra
               WHERE ra.request_id = er.id AND ra.status = 'offered') AS offered_count,
              (SELECT f.rating FROM feedback f WHERE f.request_id = er.id LIMIT 1) AS feedback_rating
       FROM exam_requests er
       LEFT JOIN users pv ON pv.id = er.primary_volunteer_id
       WHERE er.student_id = ?
       ORDER BY er.created_at DESC`,
      [studentId]
    );

    const summary = {
      active: requests.filter((r) => ['Pending', 'Offered', 'Accepted', 'No Volunteer Found'].includes(r.status)).length,
      confirmed: requests.filter((r) => r.status === 'Accepted').length,
      completed: requests.filter((r) => r.status === 'Completed').length
    };

    res.json({ requests, summary });
  } catch (err) {
    console.error('Student list requests error:', err.message);
    res.status(500).json({ error: 'Failed to load requests.' });
  }
});

// POST /api/student/requests — create a new request and trigger matching
router.post('/requests', async (req, res) => {
  try {
    const studentId = req.session.user.id;
    const examName = String(req.body.exam_name || '').trim();
    const subject = String(req.body.subject || '').trim();
    const isStemSubject = req.body.is_stem_subject === true || req.body.is_stem_subject === 'true' || req.body.is_stem_subject === 1 ? 1 : 0;
    const examDate = String(req.body.exam_date || '').trim();
    const sessionSlot = String(req.body.session_slot || '').trim().toLowerCase();
    const city = String(req.body.city || '').trim();
    const examCentre = String(req.body.exam_centre || '').trim();
    const examLanguage = String(req.body.exam_language || '').trim();
    const educationLevel = String(req.body.education_level || '').trim().toLowerCase();
    const assistanceType = String(req.body.assistance_type || '').trim().toLowerCase();

    if (examName.length < 2) return res.status(400).json({ error: 'Please enter the exam name.' });
    if (subject.length < 2) return res.status(400).json({ error: 'Please enter the subject.' });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(examDate)) return res.status(400).json({ error: 'Please choose a valid exam date.' });
    if (examDate < getTodayStr()) {
      return res.status(400).json({ error: 'Exam date cannot be in the past. Please choose today or a future date.' });
    }
    if (!['morning', 'afternoon', 'evening'].includes(sessionSlot)) {
      return res.status(400).json({ error: 'Please choose a valid exam session.' });
    }
    if (city.length < 2) return res.status(400).json({ error: 'Please enter the exam city.' });
    if (examCentre.length < 2) return res.status(400).json({ error: 'Please enter the exam centre.' });
    if (!examLanguage) return res.status(400).json({ error: 'Please select the exam language.' });
    if (!['secondary', 'higher_secondary', 'undergraduate', 'postgraduate'].includes(educationLevel)) {
      return res.status(400).json({ error: 'Please select a valid education level.' });
    }
    if (!['writing', 'reading', 'both'].includes(assistanceType)) {
      return res.status(400).json({ error: 'Please select the type of assistance needed.' });
    }

    // Block duplicate active request for the same student + date + session
    const [dups] = await db.query(
      `SELECT request_code FROM exam_requests
       WHERE student_id = ? AND exam_date = ? AND session_slot = ? AND status != 'Cancelled'
       LIMIT 1`,
      [studentId, examDate, sessionSlot]
    );
    if (dups.length > 0) {
      return res.status(409).json({
        error: `Duplicate request blocked: you already have an active request (${dups[0].request_code}) for ${examDate} (${sessionSlot}).`
      });
    }

    const requestCode = await generateRequestCode();
    const [result] = await db.query(
      `INSERT INTO exam_requests
       (request_code, student_id, exam_name, subject, is_stem_subject, exam_date, session_slot, city, exam_centre, exam_language, education_level, assistance_type, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending')`,
      [
        requestCode,
        studentId,
        examName,
        subject,
        isStemSubject,
        examDate,
        sessionSlot,
        city,
        examCentre,
        examLanguage,
        educationLevel,
        assistanceType
      ]
    );
    const requestId = result.insertId;

    await addTimelineEvent(
      db,
      requestId,
      'Request Submitted',
      `Received by ${city} coordination desk (${requestCode}).`,
      'done',
      studentId
    );

    const matchResult = await matchRequest(requestId, studentId);

    res.status(201).json({
      message: matchResult.status === 'Offered'
        ? `Request ${requestCode} submitted! Offered to ${matchResult.primary} with ${matchResult.backups} backup(s) queued.`
        : `Request ${requestCode} submitted, but no eligible volunteer is available right now. Admin has been alerted.`,
      request: {
        id: requestId,
        request_code: requestCode,
        status: matchResult.status
      }
    });
  } catch (err) {
    console.error('Create request error:', err.message);
    res.status(500).json({ error: 'Unable to submit request right now.' });
  }
});

// GET /api/student/requests/:id — request details + timeline + volunteer (contact hidden until Accepted/Completed)
router.get('/requests/:id', async (req, res) => {
  try {
    const requestId = parseInt(req.params.id, 10);
    const studentId = req.session.user.id;
    if (Number.isNaN(requestId)) return res.status(400).json({ error: 'Invalid request ID.' });

    const [rows] = await db.query(
      `SELECT er.* FROM exam_requests er WHERE er.id = ? AND er.student_id = ? LIMIT 1`,
      [requestId, studentId]
    );
    if (rows.length === 0) return res.status(404).json({ error: 'Request not found.' });

    const request = rows[0];
    const canSeeContact = ['Accepted', 'Completed'].includes(request.status);

    let primaryVolunteer = null;
    if (request.primary_volunteer_id) {
      const [vRows] = await db.query(
        `SELECT u.id, u.full_name, u.city, u.email, u.phone,
                vp.qualification_level, vp.qualification_label, vp.languages,
                vp.avg_rating, vp.completed_count, vp.verification_status
         FROM users u
         JOIN volunteer_profiles vp ON vp.user_id = u.id
         WHERE u.id = ? LIMIT 1`,
        [request.primary_volunteer_id]
      );
      if (vRows.length > 0) {
        const v = vRows[0];
        primaryVolunteer = {
          full_name: v.full_name,
          city: v.city,
          qualification_label: v.qualification_label || v.qualification_level,
          languages: parseJsonArray(v.languages),
          avg_rating: Number(v.avg_rating || 0),
          completed_count: Number(v.completed_count || 0),
          verification_status: v.verification_status,
          // PRIVACY: Only expose contact details after acceptance
          email: canSeeContact ? v.email : null,
          phone: canSeeContact ? v.phone : null
        };
      }
    }

    // Backups summary (never reveal contact details for unaccepted backups)
    const [backups] = await db.query(
      `SELECT ra.rank_order, ra.status, u.full_name, vp.qualification_label, vp.languages
       FROM request_assignments ra
       JOIN users u ON u.id = ra.volunteer_id
       JOIN volunteer_profiles vp ON vp.user_id = u.id
       WHERE ra.request_id = ? AND ra.assignment_role = 'backup' AND ra.status IN ('accepted', 'offered')
       ORDER BY FIELD(ra.status, 'accepted', 'offered'), ra.rank_order ASC`,
      [requestId]
    );

    const [timeline] = await db.query(
      `SELECT event_title, event_detail, event_state, created_at
       FROM request_timeline
       WHERE request_id = ?
       ORDER BY id ASC`,
      [requestId]
    );

    const [fbRows] = await db.query(
      `SELECT rating, highlights, comments, created_at FROM feedback WHERE request_id = ? LIMIT 1`,
      [requestId]
    );

    res.json({
      request,
      primaryVolunteer,
      backups: backups.map((b) => ({
        rank_order: b.rank_order,
        status: b.status,
        full_name: b.full_name,
        qualification_label: b.qualification_label,
        languages: parseJsonArray(b.languages)
      })),
      timeline,
      feedback: fbRows[0]
        ? { ...fbRows[0], highlights: parseJsonArray(fbRows[0].highlights) }
        : null
    });
  } catch (err) {
    console.error('Get request details error:', err.message);
    res.status(500).json({ error: 'Unable to load request details.' });
  }
});

// POST /api/student/requests/:id/cancel
router.post('/requests/:id/cancel', async (req, res) => {
  const conn = await db.getConnection();
  try {
    const requestId = parseInt(req.params.id, 10);
    const studentId = req.session.user.id;
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT * FROM exam_requests WHERE id = ? AND student_id = ? FOR UPDATE`,
      [requestId, studentId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Request not found.' });
    }
    const request = rows[0];
    if (['Completed', 'Cancelled'].includes(request.status)) {
      await conn.rollback();
      return res.status(400).json({ error: `Cannot cancel a request that is already ${request.status}.` });
    }

    await conn.query(
      `UPDATE exam_requests SET status = 'Cancelled', primary_volunteer_id = NULL, needs_admin_attention = 0 WHERE id = ?`,
      [requestId]
    );
    await conn.query(
      `UPDATE request_assignments SET status = 'expired', note = 'Request cancelled by student'
       WHERE request_id = ? AND status IN ('offered', 'accepted')`,
      [requestId]
    );
    await addTimelineEvent(conn, requestId, 'Request Cancelled', 'Cancelled by student.', 'warning', studentId);

    await conn.commit();
    res.json({ message: `Request ${request.request_code} has been cancelled.` });
  } catch (err) {
    await conn.rollback();
    console.error('Cancel request error:', err.message);
    res.status(500).json({ error: 'Unable to cancel request.' });
  } finally {
    conn.release();
  }
});

// POST /api/student/requests/:id/confirm-completion
router.post('/requests/:id/confirm-completion', async (req, res) => {
  const conn = await db.getConnection();
  try {
    const requestId = parseInt(req.params.id, 10);
    const studentId = req.session.user.id;
    await conn.beginTransaction();

    const [rows] = await conn.query(
      `SELECT * FROM exam_requests WHERE id = ? AND student_id = ? FOR UPDATE`,
      [requestId, studentId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Request not found.' });
    }
    const request = rows[0];
    if (request.status !== 'Accepted') {
      await conn.rollback();
      return res.status(400).json({ error: 'Only accepted requests can be marked as completed.' });
    }

    await conn.query(
      `UPDATE exam_requests SET status = 'Completed' WHERE id = ?`,
      [requestId]
    );
    if (request.primary_volunteer_id) {
      await conn.query(
        `UPDATE volunteer_profiles SET completed_count = completed_count + 1 WHERE user_id = ?`,
        [request.primary_volunteer_id]
      );
    }
    await addTimelineEvent(
      conn,
      requestId,
      'Exam Completed',
      'Student confirmed successful completion of the exam assistance.',
      'done',
      studentId
    );

    await conn.commit();
    res.json({ message: 'Completion confirmed! You can now share feedback for your volunteer.' });
  } catch (err) {
    await conn.rollback();
    console.error('Confirm completion error:', err.message);
    res.status(500).json({ error: 'Unable to confirm completion.' });
  } finally {
    conn.release();
  }
});

// POST /api/student/requests/:id/feedback
router.post('/requests/:id/feedback', async (req, res) => {
  const conn = await db.getConnection();
  try {
    const requestId = parseInt(req.params.id, 10);
    const studentId = req.session.user.id;
    const rating = parseInt(req.body.rating, 10);
    const highlights = Array.isArray(req.body.highlights) ? req.body.highlights.slice(0, 6) : [];
    const comments = String(req.body.comments || '').trim().slice(0, 1000);

    if (Number.isNaN(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ error: 'Please select a star rating between 1 and 5.' });
    }

    await conn.beginTransaction();
    const [rows] = await conn.query(
      `SELECT * FROM exam_requests WHERE id = ? AND student_id = ? FOR UPDATE`,
      [requestId, studentId]
    );
    if (rows.length === 0) {
      await conn.rollback();
      return res.status(404).json({ error: 'Request not found.' });
    }
    const request = rows[0];
    if (request.status !== 'Completed') {
      await conn.rollback();
      return res.status(400).json({ error: 'Feedback can only be submitted after confirming exam completion.' });
    }
    if (!request.primary_volunteer_id) {
      await conn.rollback();
      return res.status(400).json({ error: 'No volunteer assigned to rate.' });
    }

    const [existing] = await conn.query(`SELECT id FROM feedback WHERE request_id = ?`, [requestId]);
    if (existing.length > 0) {
      await conn.rollback();
      return res.status(409).json({ error: 'Feedback has already been submitted for this request.' });
    }

    await conn.query(
      `INSERT INTO feedback (request_id, student_id, volunteer_id, rating, highlights, comments)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [requestId, studentId, request.primary_volunteer_id, rating, JSON.stringify(highlights), comments]
    );

    // Recalculate volunteer average rating
    const [avgRows] = await conn.query(
      `SELECT ROUND(AVG(rating), 2) AS avg_rating FROM feedback WHERE volunteer_id = ?`,
      [request.primary_volunteer_id]
    );
    await conn.query(
      `UPDATE volunteer_profiles SET avg_rating = ? WHERE user_id = ?`,
      [avgRows[0].avg_rating || rating, request.primary_volunteer_id]
    );

    await addTimelineEvent(
      conn,
      requestId,
      'Feedback Submitted',
      `Student rated the experience ${rating} out of 5 stars.`,
      'done',
      studentId
    );

    await conn.commit();
    res.status(201).json({ message: 'Thank you! Your feedback has been saved.' });
  } catch (err) {
    await conn.rollback();
    console.error('Feedback error:', err.message);
    res.status(500).json({ error: 'Unable to save feedback.' });
  } finally {
    conn.release();
  }
});

module.exports = router;
