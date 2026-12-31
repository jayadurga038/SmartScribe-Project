// Authentication routes: register, login, logout, current user session
const express = require('express');
const bcrypt = require('bcrypt');
const db = require('../config/db');

const router = express.Router();

// Helper: generate sequential public_id like STU-2027-0004 or VOL-2027-0006
async function generatePublicId(role) {
  const prefix = role === 'student' ? 'STU' : role === 'volunteer' ? 'VOL' : 'ADM';
  const year = 2027;
  const pattern = `${prefix}-${year}-%`;
  const [rows] = await db.query(
    `SELECT public_id FROM users WHERE public_id LIKE ? ORDER BY id DESC LIMIT 1`,
    [pattern]
  );
  let nextNum = 1;
  if (rows.length > 0) {
    const parts = rows[0].public_id.split('-');
    const lastNum = parseInt(parts[2], 10);
    if (!Number.isNaN(lastNum)) nextNum = lastNum + 1;
  }
  return `${prefix}-${year}-${String(nextNum).padStart(4, '0')}`;
}

// Helper: validate email format simply
function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// POST /api/auth/register
router.post('/register', async (req, res) => {
  try {
    const role = String(req.body.role || '').trim().toLowerCase();
    const fullName = String(req.body.full_name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const phone = String(req.body.phone || '').trim();
    const city = String(req.body.city || '').trim();
    const password = String(req.body.password || '');
    const confirmPassword = String(req.body.confirm_password || '');
    const agreeTerms = req.body.agree_terms === true || req.body.agree_terms === 'true' || req.body.agree_terms === 'on';

    // Only student and volunteer can self-register
    if (!['student', 'volunteer'].includes(role)) {
      return res.status(400).json({ error: 'Please choose either Student or Volunteer.' });
    }
    if (fullName.length < 2) {
      return res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (phone.length < 7) {
      return res.status(400).json({ error: 'Please enter a valid phone number.' });
    }
    if (city.length < 2) {
      return res.status(400).json({ error: 'Please enter your city for exam centre matching.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }
    if (password !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }
    if (!agreeTerms) {
      return res.status(400).json({ error: 'Please agree to the Academic Integrity & Accessibility Code of Conduct.' });
    }

    // Check if email already exists
    const [existing] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
    if (existing.length > 0) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const publicId = await generatePublicId(role);
    const passwordHash = await bcrypt.hash(password, 10);

    const [insertResult] = await db.query(
      `INSERT INTO users (public_id, role, full_name, email, phone, city, education_level, password_hash, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)`,
      [
        publicId,
        role,
        fullName,
        email,
        phone,
        city,
        role === 'student' ? (req.body.education_level || 'undergraduate') : null,
        passwordHash
      ]
    );

    const userId = insertResult.insertId;

    // Create default volunteer_profiles row when registering as a volunteer
    if (role === 'volunteer') {
      await db.query(
        `INSERT INTO volunteer_profiles
         (user_id, qualification_level, qualification_label, is_stem, languages, assistance_types, preferred_sessions, verification_status)
         VALUES (?, 'graduate', '', 0, ?, ?, ?, 'pending')`,
        [
          userId,
          JSON.stringify(['English']),
          JSON.stringify(['both']),
          JSON.stringify(['morning', 'afternoon'])
        ]
      );
    }

    res.status(201).json({
      message: role === 'volunteer'
        ? 'Account created! Sign in to complete your profile and upload qualification proof.'
        : 'Account created! You can now sign in and submit exam assistance requests.',
      user: {
        id: userId,
        public_id: publicId,
        role,
        full_name: fullName,
        email,
        city
      }
    });
  } catch (err) {
    console.error('Register error:', err.message);
    res.status(500).json({ error: 'Unable to create account right now. Please try again.' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    const rememberMe = req.body.remember_me === true || req.body.remember_me === 'true';

    if (!isValidEmail(email) || !password) {
      return res.status(400).json({ error: 'Please enter a valid email address and password.' });
    }

    const [rows] = await db.query(
      `SELECT id, public_id, role, full_name, email, phone, city, education_level, password_hash, is_active
       FROM users WHERE email = ? LIMIT 1`,
      [email]
    );

    if (rows.length === 0) {
      return res.status(401).json({ error: 'We could not match that email and password. Please check your details.' });
    }

    const user = rows[0];
    if (!user.is_active) {
      return res.status(403).json({ error: 'Your account has been deactivated. Please contact the SmartScribe admin.' });
    }

    const passwordMatches = await bcrypt.compare(password, user.password_hash);
    if (!passwordMatches) {
      return res.status(401).json({ error: 'We could not match that email and password. Please check your details.' });
    }

    // Store minimal safe user info in session
    req.session.user = {
      id: user.id,
      public_id: user.public_id,
      role: user.role,
      full_name: user.full_name,
      email: user.email,
      city: user.city,
      education_level: user.education_level
    };

    if (rememberMe) {
      req.session.cookie.maxAge = 7 * 24 * 60 * 60 * 1000; // 7 days
    } else {
      req.session.cookie.expires = false;
    }

    const redirectMap = {
      student: '/student/dashboard',
      volunteer: '/volunteer/dashboard',
      admin: '/admin/overview'
    };

    res.json({
      message: 'Signed in successfully.',
      user: req.session.user,
      redirect: redirectMap[user.role] || '/'
    });
  } catch (err) {
    console.error('Login error:', err.message);
    res.status(500).json({ error: 'Unable to sign in right now. Please try again.' });
  }
});

// POST /api/auth/logout
router.post('/logout', (req, res) => {
  req.session.destroy(() => {
    res.clearCookie('smartscribe.sid');
    res.json({ message: 'Signed out successfully.', redirect: '/' });
  });
});

// GET /api/auth/me
router.get('/me', (req, res) => {
  if (!req.session || !req.session.user) {
    return res.status(401).json({ user: null });
  }
  res.json({ user: req.session.user });
});

module.exports = router;
