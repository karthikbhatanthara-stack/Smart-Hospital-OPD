'use strict';

const path = require('path');
const dotenv = require('dotenv');

// Load backend/.env no matter which directory the process was started from.
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

function toNumber(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * Single source of truth for MySQL connection settings.
 * Every other module reads the pool from src/db/connection.js, never from env
 * directly, so credentials live in exactly one place.
 */
const databaseConfig = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: toNumber(process.env.DB_PORT, 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'smart_hospital_opd',
  waitForConnections: true,
  connectionLimit: toNumber(process.env.DB_POOL_LIMIT, 10),
  queueLimit: 0,
  charset: 'utf8mb4_unicode_ci',
  // DATE / DATETIME / TIME are returned as strings ("2026-11-23 09:00:00").
  // This keeps dates stable across timezones and avoids off-by-one-day bugs.
  dateStrings: true,
  // Prepared statements (pool.execute) are used everywhere, so multiple
  // statements are deliberately disabled to keep SQL injection risk at zero.
  multipleStatements: false
};

const corsOrigins = (process.env.CORS_ORIGIN || 'http://localhost:3000')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

module.exports = { databaseConfig, corsOrigins };
