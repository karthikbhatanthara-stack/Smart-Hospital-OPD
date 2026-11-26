'use strict';

/**
 * Auth rate limiting audit.
 *
 * Boots a dedicated instance with a limit of 2 requests per window and proves
 * that the third attempt is refused with 429 RATE_LIMITED.
 */

const test = require('node:test');
const assert = require('node:assert/strict');

const helpers = require('./helpers');

const PORT = 4102;
const { api } = helpers.createClient(PORT);
let server;

test.before(async () => {
  server = await helpers.startServer(PORT, { AUTH_RATE_LIMIT_MAX: '2' });
});

test.after(async () => {
  await helpers.stopServer(server && server.child);
  await helpers.closeDatabase();
});

test('repeated login attempts are rate limited', async () => {
  const first = await api('POST', '/auth/login', {
    body: { email: 'nobody@example.test', password: 'WrongPass1' }
  });
  const second = await api('POST', '/auth/login', {
    body: { email: 'nobody@example.test', password: 'WrongPass1' }
  });
  const third = await api('POST', '/auth/login', {
    body: { email: 'nobody@example.test', password: 'WrongPass1' }
  });

  assert.equal(first.status, 401);
  assert.equal(second.status, 401);
  assert.equal(third.status, 429);
  assert.equal(third.body.error.code, 'RATE_LIMITED');
});
