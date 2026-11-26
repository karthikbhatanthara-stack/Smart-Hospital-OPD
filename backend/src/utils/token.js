'use strict';

const jwt = require('jsonwebtoken');

const { jwtSecret, jwtExpiresIn } = require('../config/auth');
const { httpError } = require('./httpError');

/**
 * Signs a short-lived session token. `sub` is the user id and is the only
 * claim the API trusts; the role is re-read from MySQL on every request.
 */
function signToken(user) {
  if (!jwtSecret) {
    throw httpError(500, 'AUTH_NOT_CONFIGURED', 'JWT_SECRET is not configured on the server.');
  }
  return jwt.sign(
    { sub: String(user.id), role: user.role, email: user.email },
    jwtSecret,
    { expiresIn: jwtExpiresIn, issuer: 'smart-hospital-opd' }
  );
}

/**
 * Verifies a token and translates library errors into 401 responses the
 * frontend can show without leaking internals.
 */
function verifyToken(token) {
  try {
    return jwt.verify(token, jwtSecret, { issuer: 'smart-hospital-opd' });
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw httpError(401, 'TOKEN_EXPIRED', 'Your session has expired. Please log in again.');
    }
    throw httpError(401, 'INVALID_TOKEN', 'Invalid session. Please log in again.');
  }
}

module.exports = { signToken, verifyToken };
