'use strict';

const { httpError } = require('../utils/httpError');

/**
 * requireRole('admin') / requireRole('patient', 'admin')
 *
 * Must run after requireAuth. This is the server-side half of role based
 * access control: the frontend guard is only a convenience and is never
 * trusted, every privileged endpoint re-checks the role here.
 */
function requireRole(...allowedRoles) {
  return function requireRoleMiddleware(req, res, next) {
    if (!req.user) {
      return next(httpError(401, 'AUTH_REQUIRED', 'Please log in to continue.'));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(
        httpError(403, 'FORBIDDEN', 'You do not have permission to perform this action.')
      );
    }
    return next();
  };
}

const requireAdmin = requireRole('admin');
const requirePatient = requireRole('patient');

module.exports = { requireRole, requireAdmin, requirePatient };
