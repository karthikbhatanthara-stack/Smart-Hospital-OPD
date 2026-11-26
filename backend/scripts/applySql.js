'use strict';

/**
 * Applies a .sql file to the database configured in backend/.env.
 *
 *   npm run db:setup            # schema.sql then seed.sql
 *   node scripts/applySql.js schema.sql
 *   node scripts/applySql.js seed.sql
 *
 * A dedicated single connection with `multipleStatements` is used because a
 * schema/seed file legitimately contains several statements. Application code
 * never enables multiple statements on the shared pool.
 */

const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const { databaseConfig } = require('../src/config/database');

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: node scripts/applySql.js <file.sql>');
    process.exit(1);
  }

  const filePath = path.resolve(__dirname, '..', file);
  if (!fs.existsSync(filePath)) {
    console.error(`SQL file not found: ${filePath}`);
    process.exit(1);
  }

  const sql = fs.readFileSync(filePath, 'utf8');
  // No `database` here: schema.sql creates and selects the database itself, so
  // this works even on a machine where the database does not exist yet.
  const connection = await mysql.createConnection({
    host: databaseConfig.host,
    port: databaseConfig.port,
    user: databaseConfig.user,
    password: databaseConfig.password,
    multipleStatements: true,
    dateStrings: true
  });

  try {
    console.log(`Applying ${path.basename(filePath)} ...`);
    await connection.query(sql);
    console.log(`Done: ${path.basename(filePath)}`);
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error(`Failed to apply SQL file: ${error.message}`);
  process.exit(1);
});
