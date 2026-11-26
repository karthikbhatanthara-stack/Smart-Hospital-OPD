'use strict';

const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function toNumber(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

const jwtSecret = process.env.JWT_SECRET || '';

if (!jwtSecret) {
  // Fail fast: signing tokens with a missing/empty secret would be a silent
  // security hole. The message tells the developer exactly what to fix.
  console.warn(
    '[auth] JWT_SECRET is not set. Add a long random value to backend/.env ' +
      '(for example: `openssl rand -hex 32`).'
  );
}

const authConfig = {
  jwtSecret,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  // bcrypt cost factor. 10 is the common balance of safety and login speed.
  saltRounds: toNumber(process.env.BCRYPT_SALT_ROUNDS, 10),
  rateLimit: {
    windowMinutes: toNumber(process.env.AUTH_RATE_WINDOW_MINUTES, 15),
    maxAttempts: toNumber(process.env.AUTH_RATE_LIMIT_MAX, 20)
  }
};

module.exports = authConfig;
