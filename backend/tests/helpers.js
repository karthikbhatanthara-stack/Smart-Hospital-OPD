'use strict';

/**
 * Test helpers.
 *
 * Each test file boots its own backend instance on a separate port with a raised
 * auth rate limit, so suites never interfere with the development server or with
 * each other. All data created by a suite is namespaced with a unique stamp and
 * removed in its cleanup step.
 */

const { spawn } = require('child_process');
const path = require('path');

const { query, closePool } = require('../src/db/connection');

const BACKEND_DIR = path.resolve(__dirname, '..');

function pad(value) {
  return String(value).padStart(2, '0');
}

function dateString(offsetDays = 0) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function makeStamp() {
  return `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
}

/** Letters-only unique suffix, for fields that reject digits (people's names). */
function makeNameStamp(length = 7) {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  let value = '';
  for (let index = 0; index < length; index += 1) {
    value += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return value;
}

function createClient(port) {
  const baseUrl = `http://127.0.0.1:${port}/api`;

  async function api(method, endpoint, { token, body, headers = {} } = {}) {
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...headers
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });

    const payload = await response.json().catch(() => null);
    return { status: response.status, body: payload, data: payload && payload.data };
  }

  return { api, baseUrl };
}

function startServer(port, overrides = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server.js'], {
      cwd: BACKEND_DIR,
      env: {
        ...process.env,
        PORT: String(port),
        NODE_ENV: 'test',
        AUTH_RATE_LIMIT_MAX: '1000',
        AUTH_RATE_WINDOW_MINUTES: '15',
        ...overrides
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });

    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      try {
        const response = await fetch(`http://127.0.0.1:${port}/api/health`);
        if (response.ok) {
          clearInterval(timer);
          resolve({ child, output: () => output });
          return;
        }
      } catch (error) {
        // Not listening yet.
      }

      if (attempts >= 40 || child.exitCode !== null) {
        clearInterval(timer);
        child.kill('SIGKILL');
        reject(new Error(`Test server failed to start on ${port}:\n${output}`));
      }
    }, 250);
  });
}

function stopServer(child) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null) {
      resolve();
      return;
    }
    child.once('exit', () => resolve());
    child.kill('SIGTERM');
    setTimeout(() => {
      if (child.exitCode === null) child.kill('SIGKILL');
    }, 3000);
  });
}

async function registerPatient(api, { email, name = 'Audit Patient', password = 'Audit@12345', phone = '9000000001' }) {
  const response = await api('POST', '/auth/register', {
    body: { name, email, phone, password }
  });
  if (response.status !== 201) {
    throw new Error(`Could not register ${email}: ${JSON.stringify(response.body)}`);
  }
  return response.data;
}

async function login(api, email, password) {
  const response = await api('POST', '/auth/login', { body: { email, password } });
  if (response.status !== 200) {
    throw new Error(`Could not log in ${email}: ${JSON.stringify(response.body)}`);
  }
  return response.data.token;
}

async function closeDatabase() {
  await closePool();
}

/**
 * Removes everything a suite created: notifications, appointments (which cascade
 * to queue entries), patients and doctors (which cascade to schedules).
 */
async function cleanup({ emailPrefix, doctorDepartment }) {
  const emailLike = `${emailPrefix}%`;

  await query(
    `DELETE n FROM notifications n
       JOIN users u ON u.id = n.user_id
      WHERE u.email LIKE ?`,
    [emailLike]
  );
  await query(
    `DELETE a FROM appointments a
       JOIN users u ON u.id = a.patient_id
      WHERE u.email LIKE ?`,
    [emailLike]
  );
  await query('DELETE FROM users WHERE email LIKE ?', [emailLike]);

  if (doctorDepartment) {
    await query('DELETE FROM doctors WHERE department = ?', [doctorDepartment]);
  }
}

module.exports = {
  createClient,
  startServer,
  stopServer,
  registerPatient,
  login,
  cleanup,
  closeDatabase,
  dateString,
  pad,
  makeStamp,
  makeNameStamp,
  query
};
