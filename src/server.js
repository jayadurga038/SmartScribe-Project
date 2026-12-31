// SmartScribe Express Server
// Run with: npm start

require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');

const { requireRole } = require('./middleware/auth');
const authRoutes = require('./routes/authRoutes');
const studentRoutes = require('./routes/studentRoutes');
const volunteerRoutes = require('./routes/volunteerRoutes');
const adminRoutes = require('./routes/adminRoutes');

const app = express();
const PORT = process.env.PORT || 3000;
const publicDir = path.join(__dirname, '..', 'public');

// Body parsers
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Session configuration
app.use(
  session({
    name: 'smartscribe.sid',
    secret: process.env.SESSION_SECRET || 'smartscribe_dev_secret',
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000
    }
  })
);

// Public static assets (CSS, JS, images only — uploads/ is intentionally NOT mounted here!)
app.use('/css', express.static(path.join(publicDir, 'css')));
app.use('/js', express.static(path.join(publicDir, 'js')));
app.use('/images', express.static(path.join(publicDir, 'images')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/student', studentRoutes);
app.use('/api/volunteer', volunteerRoutes);
app.use('/api/admin', adminRoutes);

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', app: 'SmartScribe' });
});

// Public Page Routes
app.get('/', (_req, res) => res.sendFile(path.join(publicDir, 'index.html')));
app.get('/login', (_req, res) => res.sendFile(path.join(publicDir, 'login.html')));
app.get('/register', (_req, res) => res.sendFile(path.join(publicDir, 'register.html')));
app.get('/unauthorized', (_req, res) => res.status(403).sendFile(path.join(publicDir, 'unauthorized.html')));

// Student Protected Page Routes
app.get('/student/dashboard', requireRole('student'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'student-dashboard.html'))
);
app.get('/student/requests/new', requireRole('student'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'new-request.html'))
);
app.get('/student/requests/:id/feedback', requireRole('student'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'feedback.html'))
);
app.get('/student/requests/:id', requireRole('student'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'request-details.html'))
);

// Volunteer Protected Page Routes
app.get('/volunteer/dashboard', requireRole('volunteer'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'volunteer-dashboard.html'))
);
app.get('/volunteer/profile', requireRole('volunteer'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'volunteer-profile.html'))
);
app.get('/volunteer/availability', requireRole('volunteer'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'availability-calendar.html'))
);

// Admin Protected Page Routes
app.get('/admin/overview', requireRole('admin'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'admin-overview.html'))
);
app.get('/admin/verifications', requireRole('admin'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'admin-verifications.html'))
);
app.get('/admin/users', requireRole('admin'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'admin-users.html'))
);
app.get('/admin/requests', requireRole('admin'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'admin-requests.html'))
);
app.get('/admin/eligibility-rules', requireRole('admin'), (_req, res) =>
  res.sendFile(path.join(publicDir, 'admin-eligibility-rules.html'))
);

// 404 Handler
app.use((req, res) => {
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found.' });
  }
  res.status(404).sendFile(path.join(publicDir, 'not-found.html'));
});

// Error Handler (catches multer file size/type errors cleanly)
app.use((err, req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'File is too large. Maximum allowed size is 2 MB.' });
  }
  const status = err.status || 500;
  if (req.originalUrl.startsWith('/api/')) {
    return res.status(status).json({ error: err.message || 'Server error.' });
  }
  res.status(status).send(err.message || 'Server error.');
});

app.listen(PORT, () => {
  console.log(`SmartScribe running at http://localhost:${PORT}`);
});
