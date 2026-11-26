#!/usr/bin/env node
'use strict';

/**
 * End-to-end test for the Smart Hospital OPD API.
 *
 * Run it against a running backend (and a seeded database):
 *
 *   cd backend
 *   npm run test:e2e
 *
 * Optional: API_URL=http://127.0.0.1:4000/api npm run test:e2e
 *
 * The script covers the whole patient and staff journey over HTTP:
 * registration → login → booking with tokens → live queue → emergency
 * prioritisation → call-next/complete/no-show → cancellation and slot release →
 * notifications and read state → dashboard analytics → role checks.
 *
 * It creates three throw-away patients per run (`e2e.<stamp>.*@example.test`)
 * and deletes them and their appointments, queue entries and notifications in a
 * finally block, so the seed data and demo state are left untouched.
 *
 * Socket.IO delivery needs real browser/websocket clients and is verified
 * manually (see the README's verification section), not by this script.
 */

const { query, closePool } = require('../src/db/connection');

const API = process.env.API_URL || 'http://127.0.0.1:4000/api';
const STAMP = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const EMAIL_PREFIX = `e2e.${STAMP}`;
const PASSWORD = 'E2e@12345';

let passed = 0;
let failed = 0;
const failures = [];

function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    passed += 1;
    console.log(`  PASS  ${name}`);
  } else {
    failed += 1;
    failures.push(name);
    console.log(`  FAIL  ${name} — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function checkTrue(name, actual) {
  check(name, Boolean(actual), true);
}

async function request(method, path, { token, body } = {}) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {})
  });

  const payload = await response.json().catch(() => null);
  return { status: response.status, body: payload, data: payload && payload.data };
}

async function login(email, password) {
  const response = await request('POST', '/auth/login', { body: { email, password } });
  return response;
}

function pad(value) {
  return String(value).padStart(2, '0');
}

function dateString(offsetDays) {
  const date = new Date();
  date.setDate(date.getDate() + offsetDays);
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Finds a future doctor/day with at least `needed` free slots. */
async function findOpenDay(doctorId, needed) {
  for (let offset = 1; offset <= 7; offset += 1) {
    const date = dateString(offset);
    const response = await request('GET', `/doctors/${doctorId}/slots?date=${date}`);
    if (response.status !== 200) continue;

    for (const session of response.data.sessions) {
      const free = session.slots.filter((slot) => slot.is_available);
      if (free.length >= needed) {
        return { date, session, free };
      }
    }
  }
  throw new Error('No doctor/day with enough free slots was found in the next 7 days.');
}

(async () => {
  console.log(`E2E base URL: ${API}`);
  console.log('');

  const patients = [
    { email: `${EMAIL_PREFIX}.a@example.test`, name: 'Test Patient A' },
    { email: `${EMAIL_PREFIX}.b@example.test`, name: 'Test Patient B' },
    { email: `${EMAIL_PREFIX}.c@example.test`, name: 'Test Patient C' }
  ];

  try {
    console.log('1. Health and registration');
    const health = await request('GET', '/health');
    check('health status', health.status, 200);
    check('database connected', health.data.database.status, 'connected');

    const tokens = [];
    for (const [index, patient] of patients.entries()) {
      const registered = await request('POST', '/auth/register', {
        body: {
          name: patient.name,
          email: patient.email,
          phone: `90000000${index}`,
          password: PASSWORD,
          confirm_password: PASSWORD
        }
      });
      check(`register ${patient.name}`, registered.status, 201);
      if (registered.status !== 201) {
        console.log('   registration error:', JSON.stringify(registered.body && registered.body.error));
      }
      check('role is patient', registered.data.user.role, 'patient');
      check('password hash not exposed', 'password_hash' in registered.data.user, false);
      tokens.push(registered.data.token);
    }

    const wrongPassword = await login(patients[0].email, 'Wrong@12345');
    check('wrong password rejected', wrongPassword.status, 401);
    check('no account enumeration', wrongPassword.body.error.code, 'INVALID_CREDENTIALS');

    const [patientA, patientB, patientC] = tokens;

    console.log('2. Session and patient restrictions');
    const me = await request('GET', '/auth/me', { token: patientA });
    check('me returns profile', me.data.user.email, patients[0].email);
    check('patient cannot read analytics', (await request('GET', '/analytics/overview', { token: patientA })).status, 403);
    check(
      'patient cannot create doctors',
      (await request('POST', '/doctors', { token: patientA, body: { name: 'X', department: 'Y' } })).status,
      403
    );

    console.log('3. Admin login and booking');
    const adminLogin = await login('admin@smarthospital.test', 'Admin@123');
    check('admin login', adminLogin.status, 200);
    const admin = adminLogin.data.token;

    const { date, session, free } = await findOpenDay(1, 4);
    console.log(`   using doctor 1 on ${date} (session ${session.id})`);

    const bookings = [];
    for (const [index, token] of tokens.entries()) {
      const slot = free[index];
      const booking = await request('POST', '/appointments', {
        token,
        body: { schedule_id: session.id, slot_time: slot.slot_time }
      });
      check(`book ${patients[index].name}`, booking.status, 201);
      check('appointment is booked', booking.data.appointment.status, 'booked');
      checkTrue('token issued', Number.isInteger(booking.data.appointment.token_no));
      bookings.push(booking.data.appointment);
    }

    check(
      'tokens are unique',
      new Set(bookings.map((booking) => booking.token_no)).size,
      bookings.length
    );

    const duplicate = await request('POST', '/appointments', {
      token: patientB,
      body: { schedule_id: session.id, slot_time: free[0].slot_time }
    });
    check('double booking rejected', duplicate.status, 409);
    check('double booking code', duplicate.body.error.code, 'SLOT_TAKEN');
    check(
      'anonymous booking rejected',
      (await request('POST', '/appointments', { body: { schedule_id: session.id, slot_time: free[1].slot_time } })).status,
      401
    );

    const mine = await request('GET', '/appointments/mine', { token: patientA });
    checkTrue(
      'history shows the new appointment',
      mine.data.appointments.some((appointment) => appointment.id === bookings[0].id)
    );
    checkTrue(
      'upcoming appointment can be cancelled',
      mine.data.appointments.find((appointment) => appointment.id === bookings[0].id).can_cancel
    );

    console.log('4. Live queue and emergency priority');
    let queue = await request('GET', `/queue?doctorId=1&date=${date}`, { token: admin });
    check('queue readable by admin', queue.status, 200);
    const bookedEntries = bookings.map((booking) =>
      queue.data.queue.entries.find((entry) => entry.id === booking.queue_entry_id)
    );
    checkTrue('every booking has a queue entry', bookedEntries.every(Boolean));
    const bookedIds = new Set(bookedEntries.map((entry) => entry.id));
    const bookedOrder = queue.data.queue.entries
      .filter((entry) => bookedIds.has(entry.id))
      .map((entry) => entry.token_no);
    check(
      'booked patients ordered by token',
      bookedOrder,
      [...bookedOrder].sort((a, b) => a - b)
    );

    const emergencyEntry = bookedEntries[2];
    const patientBlocked = await request('PATCH', `/queue/${emergencyEntry.id}/emergency`, { token: patientA });
    check('patient cannot mark emergency', patientBlocked.status, 403);

    const marked = await request('PATCH', `/queue/${emergencyEntry.id}/emergency`, { token: admin });
    check('admin marks emergency', marked.status, 200);

    queue = await request('GET', `/queue?doctorId=1&date=${date}`, { token: admin });
    check('emergency moves to the front', queue.data.queue.entries[0].id, emergencyEntry.id);
    check('emergency flag set', queue.data.queue.entries[0].is_emergency, true);
    check('emergency position is 1', queue.data.queue.entries[0].position, 1);
    check(
      'normal patients follow',
      queue.data.queue.entries.slice(1).every((entry) => entry.is_emergency === false),
      true
    );

    const markAgain = await request('PATCH', `/queue/${emergencyEntry.id}/emergency`, { token: admin });
    check('second emergency marking refused', markAgain.status, 409);
    check('already-emergency code', markAgain.body.error.code, 'ALREADY_EMERGENCY');

    console.log('5. Notifications');
    const notificationLists = await Promise.all(
      tokens.map((token) => request('GET', '/notifications', { token }))
    );
    const queueNotification = notificationLists
      .flatMap((list) => list.data.notifications)
      .find((notification) => notification.type === 'queue');
    checkTrue('approaching-turn notification stored', queueNotification);
    check('notification starts unread', queueNotification.is_read, false);

    if (queueNotification) {
      const ownerIndex = notificationLists.findIndex((list) =>
        list.data.notifications.some((notification) => notification.id === queueNotification.id)
      );
      const before = notificationLists[ownerIndex].data.unreadCount;
      const read = await request('PATCH', `/notifications/${queueNotification.id}/read`, {
        token: tokens[ownerIndex]
      });
      check('mark notification read', read.status, 200);

      const after = await request('GET', '/notifications', { token: tokens[ownerIndex] });
      check('unread count decreases', after.data.unreadCount, before - 1);
      check(
        'repeat mark is idempotent',
        (await request('PATCH', `/notifications/${queueNotification.id}/read`, { token: tokens[ownerIndex] })).status,
        200
      );
    }

    console.log('6. Call next, complete and no-show');
    const called = await request('POST', '/queue/call-next', { token: admin, body: { doctor_id: 1, date } });
    check('call-next succeeds', called.status, 200);
    check('emergency patient called first', called.data.called.entryId, emergencyEntry.id);

    const calledTwice = await request('POST', '/queue/call-next', { token: admin, body: { doctor_id: 1, date } });
    check('second call waits for completion', calledTwice.status, 409);
    check('consultation-in-progress code', calledTwice.body.error.code, 'CONSULTATION_IN_PROGRESS');

    const completed = await request('PATCH', `/queue/${emergencyEntry.id}/status`, {
      token: admin,
      body: { status: 'completed' }
    });
    check('mark consultation completed', completed.status, 200);

    const waitingNormal = queue.data.queue.entries.find(
      (entry) => entry.id !== emergencyEntry.id && entry.status === 'waiting'
    );
    const noShow = await request('PATCH', `/queue/${waitingNormal.id}/status`, {
      token: admin,
      body: { status: 'no_show' }
    });
    check('mark waiting patient no-show', noShow.status, 200);

    console.log('7. Cancellation frees the slot');
    const fourth = free[3];
    const extra = await request('POST', '/appointments', {
      token: patientA,
      body: { schedule_id: session.id, slot_time: fourth.slot_time }
    });
    check('extra booking created', extra.status, 201);

    const cancelled = await request('PATCH', `/appointments/${extra.data.appointment.id}/cancel`, {
      token: patientA
    });
    check('patient cancels appointment', cancelled.status, 200);

    const slotsAfter = await request('GET', `/doctors/1/slots?date=${date}`);
    const sessionAfter = slotsAfter.data.sessions.find((item) => item.id === session.id);
    const freed = sessionAfter.slots.find((slot) => slot.slot_time === fourth.slot_time);
    check('cancelled slot is available again', freed.is_available, true);

    queue = await request('GET', `/queue?doctorId=1&date=${date}`, { token: admin });
    check(
      'cancelled entry leaves the active queue',
      queue.data.queue.entries.some((entry) => entry.id === extra.data.appointment.queue_entry_id),
      false
    );

    console.log('8. Dashboard analytics agree with the queue');
    const overview = await request('GET', `/analytics/overview?date=${date}`, { token: admin });
    check('dashboard readable by admin', overview.status, 200);
    checkTrue('bookings counted', overview.data.summary.total >= 4);
    checkTrue('completed counted', overview.data.summary.completed >= 1);
    checkTrue('no-show counted', overview.data.summary.no_show >= 1);
    check('seven-day trend', overview.data.trend.length, 7);
    check('trend ends on the day', overview.data.trend[6].date, date);

    const meeraRow = overview.data.doctors.find((doctor) => doctor.id === 1);
    const queueStats = queue.data.queue.stats;
    check('doctor total matches queue', meeraRow.total, queueStats.total);
    check('doctor completed matches queue', meeraRow.completed, queueStats.completed);
    check('doctor no-show matches queue', meeraRow.no_show, queueStats.no_show);
    check(
      'patient still cannot read dashboard',
      (await request('GET', `/analytics/overview?date=${date}`, { token: patientA })).status,
      403
    );
    check(
      'bad date rejected',
      (await request('GET', '/analytics/overview?date=2026-02-30', { token: admin })).status,
      422
    );
    check(
      'anonymous notifications rejected',
      (await request('GET', '/notifications')).status,
      401
    );
  } finally {
    console.log('');
    console.log('9. Cleanup');
    const like = `${EMAIL_PREFIX}%`;
    await query(
      `DELETE n FROM notifications n
         JOIN users u ON u.id = n.user_id
        WHERE u.email LIKE ?`,
      [like]
    );
    await query(
      `DELETE q FROM queue_entries q
         JOIN appointments a ON a.id = q.appointment_id
         JOIN users u ON u.id = a.patient_id
        WHERE u.email LIKE ?`,
      [like]
    );
    await query(
      `DELETE a FROM appointments a
         JOIN users u ON u.id = a.patient_id
        WHERE u.email LIKE ?`,
      [like]
    );
    await query('DELETE FROM users WHERE email LIKE ?', [like]);

    const leftover = await query('SELECT COUNT(*) AS total FROM users WHERE email LIKE ?', [like]);
    check('test data removed', Number(leftover[0].total), 0);

    await closePool();
  }

  console.log('');
  console.log(`RESULT: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    console.log(`Failed checks: ${failures.join(', ')}`);
  }
  process.exit(failed === 0 ? 0 : 1);
})().catch(async (error) => {
  console.error('E2E CRASHED:', error.message);
  try {
    await closePool();
  } catch (closeError) {
    // Nothing else to do.
  }
  process.exit(1);
});
