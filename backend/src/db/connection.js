'use strict';

const mysql = require('mysql2/promise');
const { databaseConfig } = require('../config/database');

/**
 * Shared MySQL connection pool.
 * All database access in the application goes through this pool so that
 * connections are reused and transactions share the same configuration.
 */
const pool = mysql.createPool(databaseConfig);

/**
 * Run a single parameterised query with prepared statements.
 * @param {string} sql SQL text containing `?` placeholders
 * @param {Array} params values bound to the placeholders
 */
async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

/**
 * Run a parameterised query and return the first row (or null).
 */
async function queryOne(sql, params = []) {
  const rows = await query(sql, params);
  return rows.length > 0 ? rows[0] : null;
}

/**
 * Borrow a dedicated connection for a transaction.
 * Callers must always release it (see `withTransaction`).
 */
async function getConnection() {
  return pool.getConnection();
}

/**
 * Execute `work(connection)` inside a transaction.
 * Commits on success, rolls back on any thrown error, always releases.
 */
async function withTransaction(work) {
  const connection = await getConnection();
  try {
    await connection.beginTransaction();
    const result = await work(connection);
    await connection.commit();
    return result;
  } catch (error) {
    try {
      await connection.rollback();
    } catch (rollbackError) {
      // The original error is more useful than a rollback failure.
      console.error('Rollback failed:', rollbackError.message);
    }
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Verify that MySQL is reachable and the target database exists.
 * Returns connection metadata used by the health endpoint.
 */
async function verifyDatabaseConnection() {
  const [rows] = await pool.query(
    'SELECT DATABASE() AS database_name, VERSION() AS server_version, NOW() AS server_time'
  );
  const info = rows[0] || {};
  return {
    host: databaseConfig.host,
    port: databaseConfig.port,
    database: info.database_name || databaseConfig.database,
    serverVersion: info.server_version,
    serverTime: info.server_time
  };
}

async function closePool() {
  await pool.end();
}

module.exports = {
  pool,
  query,
  queryOne,
  getConnection,
  withTransaction,
  verifyDatabaseConnection,
  closePool
};
