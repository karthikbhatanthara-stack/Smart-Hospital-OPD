'use strict';

const bcrypt = require('bcryptjs');

const { query, queryOne } = require('../db/connection');
const { saltRounds } = require('../config/auth');
const { signToken } = require('../utils/token');
const { httpError } = require('../utils/httpError');
const { sendSuccess } = require('../middleware/error');
const asyncHandler = require('../utils/asyncHandler');
const {
  normalizeEmail,
  normalizeText,
  normalizePhone
} = require('../utils/validation');

// Columns that are safe to return to the client. password_hash is never included.
const PUBLIC_USER_COLUMNS = 'id, name, email, phone, role, created_at';

async function findUserById(id) {
  return queryOne(`SELECT ${PUBLIC_USER_COLUMNS} FROM users WHERE id = ?`, [id]);
}

/**
 * POST /api/auth/register
 * Public self-registration always creates a patient. The `role` field in the
 * request body is ignored, so nobody can register themselves as an admin.
 */
const register = asyncHandler(async (req, res) => {
  const name = normalizeText(req.body.name);
  const email = normalizeEmail(req.body.email);
  const phone = normalizePhone(req.body.phone);
  const password = String(req.body.password);

  const existing = await queryOne('SELECT id FROM users WHERE email = ?', [email]);
  if (existing) {
    throw httpError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
  }

  const passwordHash = await bcrypt.hash(password, saltRounds);

  let result;
  try {
    result = await query(
      'INSERT INTO users (name, email, phone, password_hash, role) VALUES (?, ?, ?, ?, ?)',
      [name, email, phone, passwordHash, 'patient']
    );
  } catch (error) {
    // The unique index is the final authority if two requests race.
    if (error.code === 'ER_DUP_ENTRY') {
      throw httpError(409, 'EMAIL_TAKEN', 'An account with this email already exists.');
    }
    throw error;
  }

  const user = await findUserById(result.insertId);
  const token = signToken(user);

  return sendSuccess(res, { token, user }, 201);
});

/**
 * POST /api/auth/login
 * Works for both patients and admins; the response tells the frontend where
 * to send the user (role based redirect).
 */
const login = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const password = String(req.body.password);

  const row = await queryOne(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash FROM users WHERE email = ?`,
    [email]
  );

  // Same generic message for unknown email and wrong password so the endpoint
  // cannot be used to discover which accounts exist.
  if (!row) {
    throw httpError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  }

  const passwordMatches = await bcrypt.compare(password, row.password_hash);
  if (!passwordMatches) {
    throw httpError(401, 'INVALID_CREDENTIALS', 'Incorrect email or password.');
  }

  const { password_hash: passwordHash, ...user } = row;
  const token = signToken(user);

  return sendSuccess(res, { token, user });
});

/**
 * GET /api/auth/me — the current session's profile (requires a valid JWT).
 */
const me = asyncHandler(async (req, res) => {
  const user = await findUserById(req.user.id);
  if (!user) {
    throw httpError(401, 'INVALID_TOKEN', 'This account no longer exists. Please log in again.');
  }
  return sendSuccess(res, { user });
});

module.exports = { register, login, me };
