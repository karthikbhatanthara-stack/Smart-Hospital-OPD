'use strict';

const { queryOne } = require('../db/connection');
const { verifyToken } = require('../utils/token');
const { httpError } = require('../utils/httpError');
const asyncHandler = require('../utils/asyncHandler');

/**
 * requireAuth — verifies the `Authorization: Bearer <jwt>` header.
 *
 * The user row is re-read from MySQL on every request so a deleted account or
 * a changed role takes effect immediately instead of living on inside an old
 * token. `req.user` never contains `password_hash`.
 */
async function loadUserFromToken(token) {
  const payload = verifyToken(token);
  const userId = Number.parseInt(payload.sub, 10);
  if (!Number.isInteger(userId) || userId <= 0) return null;

  return queryOne(
    'SELECT id, name, email, phone, role, created_at FROM users WHERE id = ?',
    [userId]
  );
}

const requireAuth = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) {
    throw httpError(401, 'AUTH_REQUIRED', 'Please log in to continue.');
  }

  let user = null;
  try {
    user = await loadUserFromToken(token);
  } catch (error) {
    // Token problems (expired / malformed) are 401s. Anything else — a database
    // outage, for example — must surface as a server error, not as "invalid
    // session", or the real cause is hidden from logs and the user.
    if (error.statusCode === 401) {
      verifyToken(token); // re-throws TOKEN_EXPIRED / INVALID_TOKEN
    }
    throw error;
  }

  if (!user) {
    throw httpError(401, 'INVALID_TOKEN', 'This account no longer exists. Please log in again.');
  }

  req.user = user;
  req.auth = { userId: user.id, role: user.role };
  return next();
});

/**
 * optionalAuth — attaches req.user when a valid token is present and simply
 * continues when it is not. Used by endpoints that behave differently for
 * admins (for example including inactive doctors) but stay public.
 */
const optionalAuth = asyncHandler(async (req, res, next) => {
  const header = req.headers.authorization || '';
  const [scheme, token] = header.split(' ');

  if (scheme !== 'Bearer' || !token) return next();

  try {
    const user = await loadUserFromToken(token);
    if (user) {
      req.user = user;
      req.auth = { userId: user.id, role: user.role };
    }
  } catch (error) {
    // Ignore invalid tokens for optional authentication.
  }

  return next();
});

module.exports = { requireAuth, optionalAuth };
