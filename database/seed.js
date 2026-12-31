/**
 * SmartScribe Database Seed Script
 * Creates the database & tables from schema.sql, then inserts:
 * - 1 Admin account
 * - 3 Student accounts
 * - 5 Volunteer accounts (4 verified, 1 pending verification) + private sample proof PDFs
 * - Default Eligibility Rules (Maximum Volunteer Qualification per student level)
 * - Volunteer Availability slots for upcoming 2027 dates
 * - Sample Exam Requests (Accepted, Offered, Pending/No Volunteer, Completed)
 */

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const bcrypt = require('bcrypt');
require('dotenv').config();

function createSamplePdfBuffer(titleText) {
  // Minimal valid 1-page PDF so the private proof viewer can display a real PDF
  const safeText = titleText.replace(/[()\\]/g, '');
  const content = `BT /F1 16 Tf 50 740 Td (SmartScribe Qualification Proof) Tj 0 -30 Td /F1 12 Tf (${safeText}) Tj ET`;
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n',
    `4 0 obj << /Length ${content.length} >> stream\n${content}\nendstream endobj\n`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n'
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(pdf.length);
    pdf += obj;
  }
  const xrefStart = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i <= objects.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

async function seed() {
  const dbName = process.env.DB_NAME || 'smartscribe';
  const connection = await mysql.createConnection({
    host: process.env.DB_HOST || 'localhost',
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    multipleStatements: true,
    dateStrings: true
  });

  try {
    console.log('1. Running schema.sql...');
    const schemaPath = path.join(__dirname, 'schema.sql');
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    await connection.query(schemaSql);
    await connection.query(`USE \`${dbName}\``);

    console.log('2. Clearing existing sample data...');
    await connection.query('SET FOREIGN_KEY_CHECKS = 0');
    const tables = [
      'admin_alerts',
      'feedback',
      'request_timeline',
      'request_assignments',
      'exam_requests',
      'eligibility_rules',
      'volunteer_availability',
      'volunteer_profiles',
      'users'
    ];
    for (const table of tables) {
      await connection.query(`TRUNCATE TABLE ${table}`);
    }
    await connection.query('SET FOREIGN_KEY_CHECKS = 1');

    // Ensure private uploads folder exists and write sample PDFs
    const uploadsDir = path.join(__dirname, '..', 'uploads');
    fs.mkdirSync(uploadsDir, { recursive: true });

    const proofs = [
      { file: 'seed_meera_nair.pdf', orig: 'Degree_Certificate_MeeraNair.pdf', text: 'Meera Nair - M.A. English Literature (Pune)' },
      { file: 'seed_karthik_rao.pdf', orig: 'BTech_Degree_KarthikRao.pdf', text: 'Karthik Rao - B.Tech Computer Science (Pune)' },
      { file: 'seed_arjun_verma.pdf', orig: 'BCom_Degree_ArjunVerma.pdf', text: 'Arjun Verma - B.Com Accounting (Pune)' },
      { file: 'seed_kavita_sundaram.pdf', orig: 'HSC_Certificate_KavitaSundaram.pdf', text: 'Kavita Sundaram - HSC Class 12 (Pune)' },
      { file: 'seed_siddharth_joshi.pdf', orig: 'MSc_Degree_SiddharthJoshi.pdf', text: 'Siddharth Joshi - M.Sc. Physics (Pune)' }
    ];
    for (const p of proofs) {
      fs.writeFileSync(path.join(uploadsDir, p.file), createSamplePdfBuffer(p.text));
    }

    console.log('3. Hashing passwords and inserting users...');
    const adminHash = await bcrypt.hash('Admin@1234', 10);
    const studentHash = await bcrypt.hash('Student@1234', 10);
    const volunteerHash = await bcrypt.hash('Volunteer@1234', 10);

    // Users
    const [adminRes] = await connection.query(
      `INSERT INTO users (public_id, role, full_name, email, phone, city, education_level, password_hash, is_active)
       VALUES (?, 'admin', ?, ?, ?, ?, NULL, ?, 1)`,
      ['ADM-2027-0001', 'Admin Desk', 'admin@smartscribe.org', '+91 90000 00001', 'Pune', adminHash]
    );
    const adminId = adminRes.insertId;

    const [stu1] = await connection.query(
      `INSERT INTO users (public_id, role, full_name, email, phone, city, education_level, password_hash, is_active)
       VALUES (?, 'student', ?, ?, ?, ?, ?, ?, 1)`,
      ['STU-2027-0001', 'Ananya Sharma', 'ananya@college.edu', '+91 98201 11223', 'Pune', 'undergraduate', studentHash]
    );
    const [stu2] = await connection.query(
      `INSERT INTO users (public_id, role, full_name, email, phone, city, education_level, password_hash, is_active)
       VALUES (?, 'student', ?, ?, ?, ?, ?, ?, 1)`,
      ['STU-2027-0002', 'Rohan Kulkarni', 'rohan@college.edu', '+91 98202 22334', 'Mumbai', 'undergraduate', studentHash]
    );
    const [stu3] = await connection.query(
      `INSERT INTO users (public_id, role, full_name, email, phone, city, education_level, password_hash, is_active)
       VALUES (?, 'student', ?, ?, ?, ?, ?, ?, 1)`,
      ['STU-2027-0003', 'Priya Natarajan', 'priya@college.edu', '+91 98203 33445', 'Chennai', 'higher_secondary', studentHash]
    );

    const volunteers = [
      {
        public_id: 'VOL-2027-0001',
        name: 'Meera Nair',
        email: 'meera@volunteer.org',
        phone: '+91 98111 44556',
        city: 'Pune',
        qual: 'postgraduate',
        label: 'M.A. English Literature',
        stem: 0,
        langs: ['English', 'Marathi', 'Hindi'],
        types: ['writing', 'reading', 'both'],
        sessions: ['morning', 'afternoon'],
        proof: proofs[0],
        status: 'verified',
        rating: 4.9,
        completed: 14
      },
      {
        public_id: 'VOL-2027-0002',
        name: 'Karthik Rao',
        email: 'karthik@volunteer.org',
        phone: '+91 98112 55667',
        city: 'Pune',
        qual: 'graduate',
        label: 'B.Tech Computer Science',
        stem: 1,
        langs: ['English', 'Marathi'],
        types: ['writing', 'reading', 'both'],
        sessions: ['morning', 'afternoon'],
        proof: proofs[1],
        status: 'verified',
        rating: 4.7,
        completed: 9
      },
      {
        public_id: 'VOL-2027-0003',
        name: 'Arjun Verma',
        email: 'arjun@volunteer.org',
        phone: '+91 98113 66778',
        city: 'Pune',
        qual: 'graduate',
        label: 'B.Com Accounting',
        stem: 0,
        langs: ['English', 'Hindi'],
        types: ['writing', 'both'],
        sessions: ['morning', 'afternoon', 'evening'],
        proof: proofs[2],
        status: 'verified',
        rating: 4.5,
        completed: 6
      },
      {
        public_id: 'VOL-2027-0004',
        name: 'Kavita Sundaram',
        email: 'kavita@volunteer.org',
        phone: '+91 98114 77889',
        city: 'Pune',
        qual: 'higher_secondary',
        label: 'Higher Secondary (HSC)',
        stem: 0,
        langs: ['English', 'Marathi', 'Tamil'],
        types: ['writing', 'reading', 'both'],
        sessions: ['morning', 'afternoon'],
        proof: proofs[3],
        status: 'verified',
        rating: 4.3,
        completed: 3
      },
      {
        public_id: 'VOL-2027-0005',
        name: 'Siddharth Joshi',
        email: 'siddharth@volunteer.org',
        phone: '+91 98115 88990',
        city: 'Pune',
        qual: 'postgraduate',
        label: 'M.Sc. Physics',
        stem: 1,
        langs: ['English', 'Marathi', 'Hindi'],
        types: ['writing', 'reading', 'both'],
        sessions: ['morning', 'evening'],
        proof: proofs[4],
        status: 'pending',
        rating: 0.0,
        completed: 0
      }
    ];

    const volIds = [];
    for (const v of volunteers) {
      const [uRes] = await connection.query(
        `INSERT INTO users (public_id, role, full_name, email, phone, city, education_level, password_hash, is_active)
         VALUES (?, 'volunteer', ?, ?, ?, ?, NULL, ?, 1)`,
        [v.public_id, v.name, v.email, v.phone, v.city, volunteerHash]
      );
      const vId = uRes.insertId;
      volIds.push(vId);
      const proofBytes = fs.statSync(path.join(uploadsDir, v.proof.file)).size;

      await connection.query(
        `INSERT INTO volunteer_profiles
         (user_id, qualification_level, qualification_label, is_stem, languages, assistance_types, preferred_sessions,
          proof_filename, proof_original_name, proof_mime_type, proof_size_bytes, verification_status, verified_by, verified_at,
          avg_rating, completed_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'application/pdf', ?, ?, ?, ?, ?, ?)`,
        [
          vId,
          v.qual,
          v.label,
          v.stem,
          JSON.stringify(v.langs),
          JSON.stringify(v.types),
          JSON.stringify(v.sessions),
          v.proof.file,
          v.proof.orig,
          proofBytes,
          v.status,
          v.status === 'verified' ? adminId : null,
          v.status === 'verified' ? new Date() : null,
          v.rating,
          v.completed
        ]
      );
    }

    console.log('4. Inserting default eligibility rules (Maximum Volunteer Qualification)...');
    const defaultRules = [
      ['secondary', 'higher_secondary', 1, 1, 0],
      ['higher_secondary', 'graduate', 1, 1, 0],
      ['undergraduate', 'postgraduate', 1, 1, 0],
      ['postgraduate', 'postgraduate', 1, 1, 0]
    ];
    for (const r of defaultRules) {
      await connection.query(
        `INSERT INTO eligibility_rules
         (student_level, max_volunteer_qualification, require_verified_proof, require_exact_language, require_stem_for_science, updated_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [r[0], r[1], r[2], r[3], r[4], adminId]
      );
    }

    console.log('5. Adding volunteer availability dates for 2027...');
    const sampleDates = [
      '2027-01-10', '2027-01-12', '2027-01-14', '2027-01-15',
      '2027-01-18', '2027-01-19', '2027-01-20', '2027-01-22',
      '2027-01-24', '2027-01-25', '2027-01-28', '2027-02-02'
    ];
    for (let i = 0; i < volIds.length; i++) {
      const sessions = volunteers[i].sessions;
      for (const dt of sampleDates) {
        for (const sess of sessions) {
          await connection.query(
            `INSERT INTO volunteer_availability (volunteer_id, available_date, session_slot) VALUES (?, ?, ?)`,
            [volIds[i], dt, sess]
          );
        }
      }
    }

    console.log('6. Seeding sample exam requests, assignments, timeline, feedback, and admin alert...');
    // Request 1: Accepted (Ananya + Meera primary + Karthik backup accepted + Arjun backup offered)
    const [req1] = await connection.query(
      `INSERT INTO exam_requests
       (request_code, student_id, exam_name, subject, is_stem_subject, exam_date, session_slot, city, exam_centre, exam_language, education_level, assistance_type, status, primary_volunteer_id)
       VALUES ('SS-2027-0001', ?, 'Semester IV Final', 'Macroeconomics', 0, '2027-01-14', 'morning', 'Pune', 'Fergusson College Exam Hall B', 'English', 'undergraduate', 'both', 'Accepted', ?)`,
      [stu1.insertId, volIds[0]]
    );
    await connection.query(
      `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status, responded_at)
       VALUES
       (?, ?, 'primary', 1, 'accepted', NOW()),
       (?, ?, 'backup', 1, 'accepted', NOW()),
       (?, ?, 'backup', 2, 'offered', NULL)`,
      [req1.insertId, volIds[0], req1.insertId, volIds[1], req1.insertId, volIds[2]]
    );
    await connection.query(
      `INSERT INTO request_timeline (request_id, event_title, event_detail, event_state, created_by)
       VALUES
       (?, 'Request Submitted', 'Received by Pune coordination desk', 'done', ?),
       (?, 'Eligibility Rule Checked', 'Undergraduate maximum qualification rule matched', 'done', NULL),
       (?, 'Primary Volunteer Accepted', 'Meera Nair accepted as primary scribe & reader', 'done', ?),
       (?, 'Backup Confirmed', 'Karthik Rao confirmed on standby', 'done', ?)`,
      [req1.insertId, stu1.insertId, req1.insertId, req1.insertId, volIds[0], req1.insertId, volIds[1]]
    );

    // Request 2: Offered (Ananya + offered to Karthik Rao)
    const [req2] = await connection.query(
      `INSERT INTO exam_requests
       (request_code, student_id, exam_name, subject, is_stem_subject, exam_date, session_slot, city, exam_centre, exam_language, education_level, assistance_type, status)
       VALUES ('SS-2027-0002', ?, 'Semester IV Final', 'Business Law', 0, '2027-01-19', 'afternoon', 'Pune', 'Fergusson College Exam Hall B', 'English', 'undergraduate', 'writing', 'Offered')`,
      [stu1.insertId]
    );
    await connection.query(
      `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status)
       VALUES
       (?, ?, 'primary', 1, 'offered'),
       (?, ?, 'backup', 1, 'offered')`,
      [req2.insertId, volIds[0], req2.insertId, volIds[1]]
    );
    await connection.query(
      `INSERT INTO request_timeline (request_id, event_title, event_detail, event_state, created_by)
       VALUES
       (?, 'Request Submitted', 'Received by Pune coordination desk', 'done', ?),
       (?, 'Volunteer Offered', 'Offer sent to top-ranked verified volunteer Meera Nair', 'active', NULL)`,
      [req2.insertId, stu1.insertId, req2.insertId]
    );

    // Request 3: Completed (awaiting feedback from Ananya)
    const [req3] = await connection.query(
      `INSERT INTO exam_requests
       (request_code, student_id, exam_name, subject, is_stem_subject, exam_date, session_slot, city, exam_centre, exam_language, education_level, assistance_type, status, primary_volunteer_id)
       VALUES ('SS-2027-0003', ?, 'Mid-Term Examination', 'Financial Accounting', 0, '2026-12-20', 'morning', 'Pune', 'BMCC Main Hall', 'English', 'undergraduate', 'both', 'Completed', ?)`,
      [stu1.insertId, volIds[0]]
    );
    await connection.query(
      `INSERT INTO request_assignments (request_id, volunteer_id, assignment_role, rank_order, status, responded_at)
       VALUES (?, ?, 'primary', 1, 'accepted', NOW())`,
      [req3.insertId, volIds[0]]
    );
    await connection.query(
      `INSERT INTO request_timeline (request_id, event_title, event_detail, event_state, created_by)
       VALUES
       (?, 'Request Submitted', 'Received by Pune coordination desk', 'done', ?),
       (?, 'Volunteer Accepted', 'Meera Nair confirmed for exam', 'done', ?),
       (?, 'Exam Completed', 'Student confirmed successful exam completion', 'done', ?)`,
      [req3.insertId, stu1.insertId, req3.insertId, volIds[0], req3.insertId, stu1.insertId]
    );

    // Request 4: No Volunteer Found in Mumbai (shows Admin Alert & Manual Assignment)
    const [req4] = await connection.query(
      `INSERT INTO exam_requests
       (request_code, student_id, exam_name, subject, is_stem_subject, exam_date, session_slot, city, exam_centre, exam_language, education_level, assistance_type, status, needs_admin_attention)
       VALUES ('SS-2027-0004', ?, 'Semester IV Final', 'Corporate Accounting', 0, '2027-01-12', 'morning', 'Mumbai', 'HR College Hall 3', 'English', 'undergraduate', 'writing', 'No Volunteer Found', 1)`,
      [stu2.insertId]
    );
    await connection.query(
      `INSERT INTO request_timeline (request_id, event_title, event_detail, event_state, created_by)
       VALUES
       (?, 'Request Submitted', 'Received by Mumbai coordination desk', 'done', ?),
       (?, 'No Volunteer Found', 'No verified available volunteer found in Mumbai; Admin alerted', 'error', NULL)`,
      [req4.insertId, stu2.insertId, req4.insertId]
    );
    await connection.query(
      `INSERT INTO admin_alerts (request_id, alert_type, message, is_resolved)
       VALUES (?, 'no_volunteer', 'Request SS-2027-0004 (Mumbai, 2027-01-12 Morning) has no eligible volunteer and needs manual assignment.', 0)`,
      [req4.insertId]
    );

    // Unused variable silence note: stu3 is seeded for directory view
    void stu3;

    console.log('Seed completed successfully!');
  } finally {
    await connection.end();
  }
}

seed().catch((err) => {
  console.error('Seed failed:', err.code || err.message);
  process.exit(1);
});
