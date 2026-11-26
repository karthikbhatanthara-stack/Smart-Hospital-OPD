'use strict';

/**
 * CLI helper: `npm run db:check`
 * Prints the MySQL connection details or a readable failure message and exits
 * with a non-zero status when the database is not reachable.
 */

const { verifyDatabaseConnection, closePool } = require('./connection');

(async () => {
  try {
    const info = await verifyDatabaseConnection();
    console.log('Database connection OK');
    console.log(`  host     : ${info.host}:${info.port}`);
    console.log(`  database : ${info.database}`);
    console.log(`  version  : ${info.serverVersion}`);
    console.log(`  time     : ${info.serverTime}`);
    process.exitCode = 0;
  } catch (error) {
    console.error('Database connection FAILED');
    console.error(`  ${error.code ? `${error.code}: ` : ''}${error.message}`);
    console.error('  Check DB_HOST / DB_PORT / DB_USER / DB_PASSWORD / DB_NAME in backend/.env');
    process.exitCode = 1;
  } finally {
    await closePool();
  }
})();
