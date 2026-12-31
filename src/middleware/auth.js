// Authentication and role-based access control middleware

// Attach user helper: checks if session exists and returns 401 for API or redirects for pages
function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) {
    if (req.originalUrl.startsWith('/api/')) {
      return res.status(401).json({ error: 'Please sign in to continue.' });
    }
    return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  }
  next();
}

// Require one or more specific roles (e.g., requireRole('student'))
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.session || !req.session.user) {
      if (req.originalUrl.startsWith('/api/')) {
        return res.status(401).json({ error: 'Please sign in to continue.' });
      }
      return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
    }

    if (!allowedRoles.includes(req.session.user.role)) {
      if (req.originalUrl.startsWith('/api/')) {
        return res.status(403).json({ error: 'You do not have permission to access this resource.' });
      }
      return res.status(403).redirect('/unauthorized');
    }

    next();
  };
}

module.exports = { requireAuth, requireRole };
