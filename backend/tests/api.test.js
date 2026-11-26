'use strict';

/**
 * REST API audit suite.
 *
 * Runs against its own backend instance (port 4100) and creates a private
 * doctor, schedules and patients for the run. Everything is removed afterwards.
 *
 * Run with:  npm test        (from backend/)
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

const helpers = require('./helpers');
const { jwtSecret } = require('../src/config/auth');

const PORT = 4100;
const stamp = helpers.makeStamp();
const nameStamp = helpers.makeNameStamp();
const emailPrefix = `audit.${stamp}.`;
const department = `AuditDept ${stamp}`;
const doctorName = `Audit Doctor ${nameStamp}`;

const PATIENT_NAMES = [
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine'
];

const { api, baseUrl } = helpers.createClient(PORT);
let server;
let admin;

let doctorId;
let tempDoctorId;
let scheduleA;
let scheduleB;
let scheduleC;
let scheduleD;
let scheduleE;
let dateA;
let dateB;
let dateC;
let dateD;
let dateE;

const patients = {};
let bookings = {};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function bodyOf(response) {
  return JSON.stringify(response.body);
}

function slot(date, time) {
  return `${date} ${time}:00`;
}

test.before(async () => {
  server = await helpers.startServer(PORT);

  admin = await helpers.login(api, 'admin@smarthospital.test', 'Admin@123');

  const doctor = await api('POST', '/doctors', {
    token: admin,
    body: { name: doctorName, department }
  });
  assert.equal(doctor.status, 201, bodyOf(doctor));
  doctorId = doctor.data.doctor.id;

  const temp = await api('POST', '/doctors', {
    token: admin,
    body: { name: `Audit Temp ${nameStamp}`, department }
  });
  assert.equal(temp.status, 201, bodyOf(temp));
  tempDoctorId = temp.data.doctor.id;

  // A separate day per session keeps each queue isolated in the assertions.
  dateA = helpers.dateString(3);
  dateB = helpers.dateString(5);
  dateC = helpers.dateString(4);
  dateD = helpers.dateString(6);
  dateE = helpers.dateString(0);

  async function createSchedule(payload) {
    const response = await api('POST', '/schedules', {
      token: admin,
      body: { doctor_id: doctorId, ...payload }
    });
    assert.equal(response.status, 201, bodyOf(response));
    return response.data.schedule;
  }

  scheduleA = await createSchedule({
    date: dateA,
    start_time: '09:00',
    end_time: '12:00',
    slot_minutes: 15,
    max_patients: 12
  });
  scheduleB = await createSchedule({
    date: dateB,
    start_time: '14:00',
    end_time: '15:00',
    slot_minutes: 20,
    max_patients: 3
  });
  scheduleC = await createSchedule({
    date: dateC,
    start_time: '09:00',
    end_time: '10:00',
    slot_minutes: 15,
    max_patients: 4
  });
  scheduleD = await createSchedule({
    date: dateD,
    start_time: '09:00',
    end_time: '09:30',
    slot_minutes: 15,
    max_patients: 2
  });
  scheduleE = await createSchedule({
    date: dateE,
    start_time: '00:00',
    end_time: '00:30',
    slot_minutes: 15,
    max_patients: 2
  });

  for (let index = 1; index <= 9; index += 1) {
    const registered = await helpers.registerPatient(api, {
      email: `${emailPrefix}p${index}@example.test`,
      name: `Audit Patient ${PATIENT_NAMES[index - 1]}`,
      phone: `90000000${String(index).padStart(2, '0')}`
    });
    patients[index] = registered;
  }

  // Five patients in doctor A's queue on date A (tokens 1..5).
  const times = ['09:00', '09:15', '09:30', '09:45', '10:00'];
  for (let index = 0; index < times.length; index += 1) {
    const booking = await api('POST', '/appointments', {
      token: patients[index + 1].token,
      body: { schedule_id: scheduleA.id, slot_time: slot(dateA, times[index]) }
    });
    assert.equal(booking.status, 201, bodyOf(booking));
    bookings[index + 1] = booking.data.appointment;
  }
});

test.after(async () => {
  await helpers.cleanup({ emailPrefix, doctorDepartment: department });
  await helpers.closeDatabase();
  await helpers.stopServer(server && server.child);
});

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

test('registration creates a patient with a bcrypt hash and ignores role', async () => {
  const email = `${emailPrefix}extra@example.test`;
  const response = await api('POST', '/auth/register', {
    body: {
      name: 'Audit Extra',
      email,
      phone: '9000000009',
      password: 'Audit@12345',
      role: 'admin'
    }
  });

  assert.equal(response.status, 201, bodyOf(response));
  assert.equal(response.data.user.role, 'patient');
  assert.equal(response.data.user.password_hash, undefined);
  assert.equal(response.data.token.split('.').length, 3);

  const rows = await helpers.query('SELECT password_hash FROM users WHERE email = ?', [email]);
  assert.equal(rows.length, 1);
  assert.match(rows[0].password_hash, /^\$2[aby]\$/);
  assert.notEqual(rows[0].password_hash, 'Audit@12345');
});

test('registration validation rejects bad input with field messages', async () => {
  const invalid = [
    { body: { name: 'A', email: 'valid@example.test', phone: '9000000001', password: 'Audit@12345' }, field: 'name' },
    { body: { name: 'Audit User', email: 'not-an-email', phone: '9000000001', password: 'Audit@12345' }, field: 'email' },
    { body: { name: 'Audit User', email: 'audit.invalid@example.test', phone: '12', password: 'Audit@12345' }, field: 'phone' },
    { body: { name: 'Audit User', email: 'audit.short@example.test', phone: '9000000001', password: 'abc' }, field: 'password' }
  ];

  for (const item of invalid) {
    const response = await api('POST', '/auth/register', { body: item.body });
    assert.equal(response.status, 422, bodyOf(response));
    assert.equal(response.body.error.code, 'VALIDATION_ERROR');
    assert.ok(response.body.error.details[item.field], `missing details.${item.field}`);
  }

  const missing = await api('POST', '/auth/register', { body: {} });
  assert.equal(missing.status, 422);
  assert.equal(Object.keys(missing.body.error.details).length, 4);
});

test('duplicate email is refused', async () => {
  const response = await api('POST', '/auth/register', {
    body: {
      name: 'Audit Duplicate',
      email: patients[1].user.email,
      phone: '9000000011',
      password: 'Audit@12345'
    }
  });
  assert.equal(response.status, 409, bodyOf(response));
  assert.equal(response.body.error.code, 'EMAIL_TAKEN');
});

test('login accepts correct credentials and refuses wrong ones identically', async () => {
  const good = await api('POST', '/auth/login', {
    body: { email: patients[1].user.email, password: 'Audit@12345' }
  });
  assert.equal(good.status, 200);
  assert.equal(good.data.user.role, 'patient');

  const wrong = await api('POST', '/auth/login', {
    body: { email: patients[1].user.email, password: 'WrongPass1' }
  });
  const unknown = await api('POST', '/auth/login', {
    body: { email: `${emailPrefix}nobody@example.test`, password: 'WrongPass1' }
  });

  assert.equal(wrong.status, 401);
  assert.equal(unknown.status, 401);
  assert.equal(wrong.body.error.code, 'INVALID_CREDENTIALS');
  assert.equal(wrong.body.error.message, unknown.body.error.message);
});

test('token handling covers missing, malformed and expired tokens', async () => {
  const missing = await api('GET', '/auth/me');
  assert.equal(missing.status, 401);
  assert.equal(missing.body.error.code, 'AUTH_REQUIRED');

  const malformed = await api('GET', '/auth/me', { token: 'not-a-token' });
  assert.equal(malformed.status, 401);
  assert.equal(malformed.body.error.code, 'INVALID_TOKEN');

  const expired = jwt.sign(
    { sub: String(patients[1].user.id), role: 'patient' },
    jwtSecret,
    { expiresIn: -60, issuer: 'smart-hospital-opd' }
  );
  const expiredResponse = await api('GET', '/auth/me', { token: expired });
  assert.equal(expiredResponse.status, 401);
  assert.equal(expiredResponse.body.error.code, 'TOKEN_EXPIRED');

  const valid = await api('GET', '/auth/me', { token: patients[1].token });
  assert.equal(valid.status, 200);
  assert.equal(valid.data.user.email, patients[1].user.email);
});

test('role-based access is enforced on the server', async () => {
  const patientToken = patients[1].token;

  assert.equal((await api('POST', '/doctors', { token: patientToken, body: { name: 'X Y', department: 'Zed' } })).status, 403);
  assert.equal((await api('POST', '/schedules', { token: patientToken, body: {} })).status, 403);
  assert.equal((await api('POST', '/queue/call-next', { token: patientToken, body: { doctor_id: doctorId, date: dateA } })).status, 403);
  assert.equal((await api('GET', '/analytics/overview', { token: patientToken })).status, 403);

  assert.equal((await api('POST', '/appointments', { token: admin, body: {} })).status, 403);
  assert.equal((await api('GET', '/queue/my-status', { token: admin })).status, 403);

  assert.equal((await api('GET', '/notifications', { token: admin })).status, 200);
});

test('inputs are parameterised and SQL injection attempts fail safely', async () => {
  const injection = await api('POST', '/auth/login', {
    body: { email: "x' OR '1'='1@example.test", password: "' OR 1=1 --" }
  });
  // Rejected by input validation (422) or authentication (401); never a bypass.
  assert.ok([401, 422].includes(injection.status), `unexpected status ${injection.status}`);
  assert.ok(injection.status !== 200);

  const badDoctorId = await api('GET', '/doctors/1%20OR%201=1/schedules');
  assert.equal(badDoctorId.status, 400);

  const badQueueParam = await api('GET', '/queue?doctorId=1%20OR%201=1', { token: admin });
  assert.equal(badQueueParam.status, 400);

  const badSlot = await api('POST', '/appointments', {
    token: patients[1].token,
    body: { schedule_id: scheduleA.id, slot_time: "2026-01-01 09:00:00' OR '1'='1" }
  });
  assert.equal(badSlot.status, 422);
});

test('cross-origin requests are refused', async () => {
  const foreign = await fetch(`${baseUrl}/health`, {
    headers: { Origin: 'https://evil.example' }
  });
  const foreignPayload = await foreign.json();
  assert.equal(foreign.status, 403);
  assert.equal(foreignPayload.error.code, 'CORS_FORBIDDEN');

  const allowed = await fetch(`${baseUrl}/health`, {
    headers: { Origin: 'http://localhost:3000' }
  });
  assert.equal(allowed.status, 200);
});

test('invalid JSON and unknown routes return structured errors', async () => {
  const response = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{"email":'
  });
  const payload = await response.json();
  assert.equal(response.status, 400);
  assert.equal(payload.error.code, 'INVALID_JSON');

  const missing = await api('GET', '/does-not-exist');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'NOT_FOUND');
});

// ---------------------------------------------------------------------------
// Doctors
// ---------------------------------------------------------------------------

test('doctor creation validates input and prevents duplicates', async () => {
  const duplicate = await api('POST', '/doctors', {
    token: admin,
    body: { name: doctorName, department }
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'DOCTOR_EXISTS');

  const empty = await api('POST', '/doctors', {
    token: admin,
    body: { name: '', department }
  });
  assert.equal(empty.status, 422);

  const badId = await api('PUT', '/doctors/abc', {
    token: admin,
    body: { name: 'Someone', department }
  });
  assert.equal(badId.status, 400);

  const unknown = await api('PUT', '/doctors/999999', {
    token: admin,
    body: { name: 'Someone', department }
  });
  assert.equal(unknown.status, 404);
});

test('doctor updates and deactivation hide the doctor from patients', async () => {
  const updated = await api('PUT', `/doctors/${tempDoctorId}`, {
    token: admin,
    body: { name: `Audit Temp ${nameStamp}`, department, is_active: false }
  });
  assert.equal(updated.status, 200, bodyOf(updated));
  assert.equal(updated.data.doctor.is_active, false);

  const publicList = await api('GET', '/doctors');
  assert.equal(publicList.status, 200);
  assert.equal(publicList.data.doctors.some((doctor) => doctor.id === tempDoctorId), false);

  const patientTryingInactive = await api('GET', '/doctors?includeInactive=true', {
    token: patients[1].token
  });
  assert.equal(patientTryingInactive.data.doctors.some((doctor) => doctor.id === tempDoctorId), false);

  const adminList = await api('GET', '/doctors?includeInactive=true', { token: admin });
  const inactive = adminList.data.doctors.find((doctor) => doctor.id === tempDoctorId);
  assert.equal(inactive.is_active, false);
});

test('inactive doctors cannot be booked and expose no slots', async () => {
  const slots = await api('GET', `/doctors/${tempDoctorId}/slots?date=${dateA}`);
  assert.equal(slots.status, 200);
  assert.deepEqual(slots.data.sessions, []);
});

// ---------------------------------------------------------------------------
// Schedules
// ---------------------------------------------------------------------------

test('schedule listing and slot generation are correct', async () => {
  const listing = await api('GET', `/doctors/${doctorId}/schedules?date=${dateA}`);
  assert.equal(listing.status, 200);
  assert.equal(listing.data.schedules.length, 1);
  assert.equal(listing.data.schedules[0].id, scheduleA.id);
  assert.equal(listing.data.schedules[0].slot_count, 12);
  assert.equal(Number(listing.data.schedules[0].booked_count), 5);

  const upcoming = await api('GET', `/doctors/${doctorId}/schedules`);
  assert.equal(upcoming.status, 200);
  assert.ok(upcoming.data.schedules.every((item) => item.date >= dateE));

  const slots = await api('GET', `/doctors/${doctorId}/slots?date=${dateA}`);
  assert.equal(slots.status, 200);
  const session = slots.data.sessions.find((item) => item.id === scheduleA.id);
  assert.equal(session.slots.length, 12);
  assert.equal(session.slots_available, 7);
  assert.equal(session.slots[0].is_available, false);
  assert.equal(session.slots[0].reason, 'booked');
  assert.equal(session.slots[5].is_available, true);
  assert.equal(session.slots[5].start, '10:15');
});

test('schedule validation rejects impossible sessions', async () => {
  const overlap = await api('POST', '/schedules', {
    token: admin,
    body: { doctor_id: doctorId, date: dateA, start_time: '10:00', end_time: '11:00', slot_minutes: 15, max_patients: 4 }
  });
  assert.equal(overlap.status, 409);
  assert.equal(overlap.body.error.code, 'SCHEDULE_OVERLAP');

  const backwards = await api('POST', '/schedules', {
    token: admin,
    body: { doctor_id: doctorId, date: dateD, start_time: '11:00', end_time: '10:00', slot_minutes: 15, max_patients: 2 }
  });
  assert.equal(backwards.status, 422);

  const past = await api('POST', '/schedules', {
    token: admin,
    body: { doctor_id: doctorId, date: helpers.dateString(-1), start_time: '09:00', end_time: '10:00', slot_minutes: 15, max_patients: 2 }
  });
  assert.equal(past.status, 422);

  const tooMany = await api('POST', '/schedules', {
    token: admin,
    body: { doctor_id: doctorId, date: dateD, start_time: '11:00', end_time: '11:30', slot_minutes: 15, max_patients: 5 }
  });
  assert.equal(tooMany.status, 422);

  const badSlot = await api('POST', '/schedules', {
    token: admin,
    body: { doctor_id: doctorId, date: dateD, start_time: '11:00', end_time: '11:30', slot_minutes: 3, max_patients: 2 }
  });
  assert.equal(badSlot.status, 422);

  const unknownDoctor = await api('POST', '/schedules', {
    token: admin,
    body: { doctor_id: 999999, date: dateD, start_time: '11:00', end_time: '11:30', slot_minutes: 15, max_patients: 2 }
  });
  assert.equal(unknownDoctor.status, 404);
});

test('schedule editing and deletion respect live bookings', async () => {
  const structural = await api('PUT', `/schedules/${scheduleA.id}`, {
    token: admin,
    body: { start_time: '08:00', end_time: '11:00' }
  });
  assert.equal(structural.status, 409);
  assert.equal(structural.body.error.code, 'SCHEDULE_HAS_APPOINTMENTS');

  const capacity = await api('PUT', `/schedules/${scheduleA.id}`, {
    token: admin,
    body: { max_patients: 20 }
  });
  assert.equal(capacity.status, 422, '20 exceeds the 12 generated slots');

  const lowered = await api('PUT', `/schedules/${scheduleA.id}`, {
    token: admin,
    body: { max_patients: 4 }
  });
  assert.equal(lowered.status, 409);
  assert.equal(lowered.body.error.code, 'CAPACITY_BELOW_BOOKED');

  const raise = await api('PUT', `/schedules/${scheduleA.id}`, {
    token: admin,
    body: { max_patients: 12 }
  });
  assert.equal(raise.status, 200);

  const deleted = await api('DELETE', `/schedules/${scheduleD.id}`, { token: admin });
  assert.equal(deleted.status, 200);

  const blocked = await api('DELETE', `/schedules/${scheduleA.id}`, { token: admin });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'SCHEDULE_HAS_APPOINTMENTS');
});

// ---------------------------------------------------------------------------
// Appointment booking
// ---------------------------------------------------------------------------

test('booking creates exactly one appointment and queue entry with a token', async () => {
  const response = await api('POST', '/appointments', {
    token: patients[6].token,
    body: { schedule_id: scheduleA.id, slot_time: slot(dateA, '10:15') }
  });

  assert.equal(response.status, 201, bodyOf(response));
  const appointment = response.data.appointment;
  assert.equal(appointment.status, 'booked');
  assert.equal(Number(appointment.token_no), 6);
  assert.ok(appointment.queue_entry_id);

  const rows = await helpers.query(
    `SELECT a.id, q.id AS queue_id, q.token_no
       FROM appointments a
       JOIN queue_entries q ON q.appointment_id = a.id
      WHERE a.id = ?`,
    [appointment.id]
  );
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].token_no), 6);

  bookings.extra = appointment;
});

test('booking validation, duplicates, past slots and roles are enforced', async () => {
  const duplicate = await api('POST', '/appointments', {
    token: patients[1].token,
    body: { schedule_id: scheduleA.id, slot_time: slot(dateA, '09:00') }
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'SLOT_TAKEN');

  const misaligned = await api('POST', '/appointments', {
    token: patients[1].token,
    body: { schedule_id: scheduleA.id, slot_time: slot(dateA, '09:07') }
  });
  assert.equal(misaligned.status, 422);

  const otherSession = await api('POST', '/appointments', {
    token: patients[1].token,
    body: { schedule_id: scheduleB.id, slot_time: slot(dateA, '09:00') }
  });
  assert.equal(otherSession.status, 422);

  const past = await api('POST', '/appointments', {
    token: patients[1].token,
    body: { schedule_id: scheduleE.id, slot_time: slot(dateE, '00:00') }
  });
  assert.equal(past.status, 422);
  assert.equal(past.body.error.code, 'SLOT_IN_PAST');

  const invalidSlot = await api('POST', '/appointments', {
    token: patients[1].token,
    body: { schedule_id: scheduleA.id, slot_time: 'next tuesday' }
  });
  assert.equal(invalidSlot.status, 422);

  const anonymous = await api('POST', '/appointments', {
    body: { schedule_id: scheduleA.id, slot_time: slot(dateA, '10:30') }
  });
  assert.equal(anonymous.status, 401);
});

test('appointment history and cancellation release the slot', async () => {
  const history = await api('GET', '/appointments/mine', { token: patients[6].token });
  assert.equal(history.status, 200);
  const mine = history.data.appointments.find((item) => item.id === bookings.extra.id);
  assert.equal(mine.can_cancel, true);

  const otherPatient = await api('PATCH', `/appointments/${bookings.extra.id}/cancel`, {
    token: patients[1].token
  });
  assert.equal(otherPatient.status, 404);

  const cancelled = await api('PATCH', `/appointments/${bookings.extra.id}/cancel`, {
    token: patients[6].token
  });
  assert.equal(cancelled.status, 200);

  const rows = await helpers.query(
    `SELECT a.status AS appointment_status, q.status AS queue_status
       FROM appointments a JOIN queue_entries q ON q.appointment_id = a.id
      WHERE a.id = ?`,
    [bookings.extra.id]
  );
  assert.equal(rows[0].appointment_status, 'cancelled');
  assert.equal(rows[0].queue_status, 'cancelled');

  const slots = await api('GET', `/doctors/${doctorId}/slots?date=${dateA}`);
  const freed = slots.data.sessions[0].slots.find((item) => item.slot_time === slot(dateA, '10:15'));
  assert.equal(freed.is_available, true);

  const again = await api('PATCH', `/appointments/${bookings.extra.id}/cancel`, {
    token: patients[6].token
  });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'NOT_CANCELLABLE');
});

test('simultaneous booking of one slot yields exactly one appointment', async () => {
  const payload = { schedule_id: scheduleC.id, slot_time: slot(dateC, '09:00') };
  const [first, second] = await Promise.all([
    api('POST', '/appointments', { token: patients[1].token, body: payload }),
    api('POST', '/appointments', { token: patients[2].token, body: payload })
  ]);

  const statuses = [first.status, second.status].sort();
  assert.deepEqual(statuses, [201, 409]);
  const conflict = [first, second].find((response) => response.status === 409);
  assert.equal(conflict.body.error.code, 'SLOT_TAKEN');

  const rows = await helpers.query(
    'SELECT COUNT(*) AS total FROM appointments WHERE doctor_id = ? AND slot_time = ?',
    [doctorId, slot(dateC, '09:00')]
  );
  assert.equal(Number(rows[0].total), 1);
});

test('parallel bookings of different slots both succeed with unique tokens', async () => {
  const [first, second] = await Promise.all([
    api('POST', '/appointments', { token: patients[3].token, body: { schedule_id: scheduleC.id, slot_time: slot(dateC, '09:15') } }),
    api('POST', '/appointments', { token: patients[4].token, body: { schedule_id: scheduleC.id, slot_time: slot(dateC, '09:30') } })
  ]);

  assert.equal(first.status, 201, bodyOf(first));
  assert.equal(second.status, 201, bodyOf(second));
  assert.notEqual(first.data.appointment.token_no, second.data.appointment.token_no);
});

test('a full session refuses further bookings without side effects', async () => {
  const times = ['14:00', '14:20', '14:40'];
  for (let index = 0; index < times.length; index += 1) {
    const response = await api('POST', '/appointments', {
      token: patients[index + 6].token,
      body: { schedule_id: scheduleB.id, slot_time: slot(dateB, times[index]) }
    });
    assert.equal(response.status, 201, bodyOf(response));
  }

  const before = await helpers.query(
    'SELECT COUNT(*) AS total FROM appointments WHERE schedule_id = ?',
    [scheduleB.id]
  );

  const full = await api('POST', '/appointments', {
    token: patients[1].token,
    body: { schedule_id: scheduleB.id, slot_time: slot(dateB, '14:00') }
  });
  assert.equal(full.status, 409);
  assert.equal(full.body.error.code, 'SESSION_FULL');

  const after = await helpers.query(
    'SELECT COUNT(*) AS total FROM appointments WHERE schedule_id = ?',
    [scheduleB.id]
  );
  assert.equal(Number(after[0].total), Number(before[0].total));
});

// ---------------------------------------------------------------------------
// Queue management
// ---------------------------------------------------------------------------

test('queue ordering, positions, estimates and visibility are correct', async () => {
  const adminView = await api('GET', `/queue?doctorId=${doctorId}&date=${dateA}`, { token: admin });
  assert.equal(adminView.status, 200);
  const queue = adminView.data.queue;

  assert.deepEqual(queue.entries.map((entry) => entry.token_no), [1, 2, 3, 4, 5]);
  assert.deepEqual(queue.entries.map((entry) => entry.position), [1, 2, 3, 4, 5]);
  assert.deepEqual(queue.entries.map((entry) => entry.patients_ahead), [0, 1, 2, 3, 4]);
  assert.deepEqual(queue.entries.map((entry) => entry.estimated_wait_minutes), [0, 10, 20, 30, 40]);
  assert.equal(queue.stats.waiting, 5);
  assert.equal(queue.stats.cancelled, 1);
  assert.equal(queue.stats.total, 6);
  assert.equal(queue.entries[0].patient_name, 'Audit Patient One');

  const patientView = await api('GET', `/queue?doctorId=${doctorId}&date=${dateA}`, {
    token: patients[2].token
  });
  assert.equal(patientView.status, 200);
  assert.equal(patientView.data.queue.entries[0].patient_name, undefined);
  assert.equal(patientView.data.queue.entries[0].patient_id, undefined);
});

test('call-next is admin-only, one consultation at a time, and ordered', async () => {
  const patientAttempt = await api('POST', '/queue/call-next', {
    token: patients[1].token,
    body: { doctor_id: doctorId, date: dateA }
  });
  assert.equal(patientAttempt.status, 403);

  const called = await api('POST', '/queue/call-next', {
    token: admin,
    body: { doctor_id: doctorId, date: dateA }
  });
  assert.equal(called.status, 200, bodyOf(called));
  assert.equal(called.data.called.tokenNo, 1);

  const duplicate = await api('POST', '/queue/call-next', {
    token: admin,
    body: { doctor_id: doctorId, date: dateA }
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.code, 'CONSULTATION_IN_PROGRESS');

  const snapshot = await api('GET', `/queue?doctorId=${doctorId}&date=${dateA}`, { token: admin });
  assert.equal(snapshot.data.queue.entries[0].status, 'in_consultation');
  assert.equal(snapshot.data.queue.entries[0].token_no, 1);
});

test('invalid status transitions and unknown entries are rejected', async () => {
  const entry2 = bookings[2].queue_entry_id;
  const entry1 = bookings[1].queue_entry_id;

  const waitingToCompleted = await api('PATCH', `/queue/${entry2}/status`, {
    token: admin,
    body: { status: 'completed' }
  });
  assert.equal(waitingToCompleted.status, 409);
  assert.equal(waitingToCompleted.body.error.code, 'INVALID_STATUS_TRANSITION');

  const consultationToNoShow = await api('PATCH', `/queue/${entry1}/status`, {
    token: admin,
    body: { status: 'no_show' }
  });
  assert.equal(consultationToNoShow.status, 409);

  const unknown = await api('PATCH', '/queue/999999/status', {
    token: admin,
    body: { status: 'completed' }
  });
  assert.equal(unknown.status, 404);

  const invalidStatus = await api('PATCH', `/queue/${entry2}/status`, {
    token: admin,
    body: { status: 'teleported' }
  });
  assert.equal(invalidStatus.status, 422);
});

test('no-show removes a patient from the active queue', async () => {
  const entry2 = bookings[2].queue_entry_id;
  const response = await api('PATCH', `/queue/${entry2}/status`, {
    token: admin,
    body: { status: 'no_show' }
  });
  assert.equal(response.status, 200);

  const snapshot = await api('GET', `/queue?doctorId=${doctorId}&date=${dateA}`, { token: admin });
  assert.equal(snapshot.data.queue.entries.some((entry) => entry.id === entry2), false);
  assert.equal(snapshot.data.queue.stats.waiting, 3);
  assert.equal(snapshot.data.queue.stats.no_show, 1);
});

test('emergency prioritisation reorders by marking time and recalculates positions', async () => {
  const entry5 = bookings[5].queue_entry_id;
  const entry4 = bookings[4].queue_entry_id;
  const entry3 = bookings[3].queue_entry_id;

  const first = await api('PATCH', `/queue/${entry5}/emergency`, { token: admin });
  assert.equal(first.status, 200, bodyOf(first));
  assert.equal(first.data.emergency.is_emergency, true);

  await sleep(1100);
  const second = await api('PATCH', `/queue/${entry4}/emergency`, { token: admin });
  assert.equal(second.status, 200);

  const snapshot = await api('GET', `/queue?doctorId=${doctorId}&date=${dateA}`, { token: admin });
  const order = snapshot.data.queue.entries.map((entry) => entry.token_no);
  assert.deepEqual(order, [1, 5, 4, 3]);
  assert.deepEqual(snapshot.data.queue.entries.map((entry) => entry.position), [1, 2, 3, 4]);
  assert.equal(snapshot.data.queue.entries[1].is_emergency, true);
  assert.equal(snapshot.data.queue.entries[2].is_emergency, true);
  assert.equal(snapshot.data.queue.entries[3].is_emergency, false);
  assert.equal(snapshot.data.queue.stats.emergency, 2);

  const again = await api('PATCH', `/queue/${entry5}/emergency`, { token: admin });
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'ALREADY_EMERGENCY');

  // Only waiting entries can become emergencies; entry1 is in consultation.
  const notWaiting = await api('PATCH', `/queue/${bookings[1].queue_entry_id}/emergency`, {
    token: admin
  });
  assert.equal(notWaiting.status, 409);
  assert.equal(notWaiting.body.error.code, 'NOT_WAITING');

  const unknown = await api('PATCH', '/queue/999999/emergency', { token: admin });
  assert.equal(unknown.status, 404);
});

test('completing a consultation lets the next emergency patient be called', async () => {
  const entry1 = bookings[1].queue_entry_id;
  const entry5 = bookings[5].queue_entry_id;

  const completed = await api('PATCH', `/queue/${entry1}/status`, {
    token: admin,
    body: { status: 'completed' }
  });
  assert.equal(completed.status, 200);

  const next = await api('POST', '/queue/call-next', {
    token: admin,
    body: { doctor_id: doctorId, date: dateA }
  });
  assert.equal(next.status, 200, bodyOf(next));
  assert.equal(next.data.called.entryId, entry5);

  const snapshot = await api('GET', `/queue?doctorId=${doctorId}&date=${dateA}`, { token: admin });
  const order = snapshot.data.queue.entries.map((entry) => entry.token_no);
  assert.deepEqual(order, [5, 4, 3]);
  assert.equal(snapshot.data.queue.entries[0].status, 'in_consultation');
  assert.equal(snapshot.data.queue.entries[1].position, 2);
  assert.equal(snapshot.data.queue.entries[1].estimated_wait_minutes, 10);
  assert.equal(snapshot.data.queue.entries[2].estimated_wait_minutes, 20);
  assert.equal(snapshot.data.queue.stats.completed, 1);
  assert.equal(snapshot.data.queue.stats.no_show, 1);
  assert.equal(snapshot.data.queue.stats.waiting, 2);
  assert.equal(snapshot.data.queue.stats.emergency, 2);
});

test('concurrent call-next requests call exactly one patient', async () => {
  const doctor = await api('POST', '/doctors', {
    token: admin,
    body: { name: `Audit Concurrent ${nameStamp}`, department }
  });
  assert.equal(doctor.status, 201);
  const concurrentDoctorId = doctor.data.doctor.id;

  const schedule = await api('POST', '/schedules', {
    token: admin,
    body: {
      doctor_id: concurrentDoctorId,
      date: dateC,
      start_time: '11:00',
      end_time: '12:00',
      slot_minutes: 15,
      max_patients: 4
    }
  });
  assert.equal(schedule.status, 201, bodyOf(schedule));

  for (let index = 0; index < 2; index += 1) {
    const booking = await api('POST', '/appointments', {
      token: patients[index + 1].token,
      body: { schedule_id: schedule.data.schedule.id, slot_time: slot(dateC, `11:${String(index * 15).padStart(2, '0')}`) }
    });
    assert.equal(booking.status, 201, bodyOf(booking));
  }

  const [first, second] = await Promise.all([
    api('POST', '/queue/call-next', { token: admin, body: { doctor_id: concurrentDoctorId, date: dateC } }),
    api('POST', '/queue/call-next', { token: admin, body: { doctor_id: concurrentDoctorId, date: dateC } })
  ]);

  const statuses = [first.status, second.status].sort();
  assert.deepEqual(statuses, [200, 409]);

  const rows = await helpers.query(
    "SELECT COUNT(*) AS total FROM queue_entries WHERE doctor_id = ? AND queue_date = ? AND status = 'in_consultation'",
    [concurrentDoctorId, dateC]
  );
  assert.equal(Number(rows[0].total), 1);
});

test('calling an empty queue is refused', async () => {
  const emptyDoctor = await api('POST', '/doctors', {
    token: admin,
    body: { name: `Audit Empty ${nameStamp}`, department }
  });
  const response = await api('POST', '/queue/call-next', {
    token: admin,
    body: { doctor_id: emptyDoctor.data.doctor.id, date: dateA }
  });
  assert.equal(response.status, 409);
  assert.equal(response.body.error.code, 'QUEUE_EMPTY');
});

test('my-status returns the patient queue shape and is patient-only', async () => {
  const response = await api('GET', '/queue/my-status', { token: patients[1].token });
  assert.equal(response.status, 200);
  assert.ok(Array.isArray(response.data.entries));
  assert.ok('average_consultation_minutes' in response.data);
});

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

test('approaching-turn notifications are created once for the right patients', async () => {
  const rows = await helpers.query(
    `SELECT q.token_no, n.id, n.is_read, n.type, n.user_id
       FROM notifications n
       JOIN queue_entries q ON n.dedupe_key = CONCAT('queue-approach:', q.id)
      WHERE q.doctor_id = ? AND q.queue_date = ?
      ORDER BY q.token_no`,
    [doctorId, dateA]
  );

  const tokens = rows.map((row) => Number(row.token_no));
  assert.deepEqual(tokens.sort((a, b) => a - b), [2, 3, 4, 5]);
  assert.ok(rows.every((row) => row.type === 'queue' && Number(row.is_read) === 0));

  const duplicates = await helpers.query(
    `SELECT dedupe_key, COUNT(*) AS total
       FROM notifications
      WHERE dedupe_key LIKE 'queue-approach:%'
      GROUP BY dedupe_key HAVING total > 1`
  );
  assert.equal(duplicates.length, 0);
});

test('notifications are private, countable and markable as read', async () => {
  const list = await api('GET', '/notifications', { token: patients[2].token });
  assert.equal(list.status, 200);
  const queueNotification = list.data.notifications.find((item) => item.type === 'queue');
  assert.ok(queueNotification);
  assert.equal(list.data.unreadCount >= 1, true);

  const otherRead = await api('PATCH', `/notifications/${queueNotification.id}/read`, {
    token: patients[1].token
  });
  assert.equal(otherRead.status, 404);

  const read = await api('PATCH', `/notifications/${queueNotification.id}/read`, {
    token: patients[2].token
  });
  assert.equal(read.status, 200);
  assert.equal(read.data.notification.is_read, true);

  const after = await api('GET', '/notifications', { token: patients[2].token });
  assert.equal(
    after.data.notifications.find((item) => item.id === queueNotification.id).is_read,
    true
  );
  assert.equal(after.data.unreadCount, list.data.unreadCount - 1);

  const repeat = await api('PATCH', `/notifications/${queueNotification.id}/read`, {
    token: patients[2].token
  });
  assert.equal(repeat.status, 200);

  const unknown = await api('PATCH', '/notifications/999999/read', {
    token: patients[2].token
  });
  assert.equal(unknown.status, 404);
});

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

test('dashboard analytics match the live queue and the database', async () => {
  const [overview, queue] = await Promise.all([
    api('GET', `/analytics/overview?date=${dateA}`, { token: admin }),
    api('GET', `/queue?doctorId=${doctorId}&date=${dateA}`, { token: admin })
  ]);

  assert.equal(overview.status, 200, bodyOf(overview));
  const summary = overview.data.summary;
  const stats = queue.data.queue.stats;

  assert.equal(summary.total, stats.total);
  assert.equal(summary.waiting, stats.waiting);
  assert.equal(summary.in_consultation, stats.in_consultation);
  assert.equal(summary.completed, stats.completed);
  assert.equal(summary.no_show, stats.no_show);
  assert.equal(summary.cancelled, stats.cancelled);
  assert.equal(summary.emergency, stats.emergency);
  assert.equal(summary.completion_rate, Math.round((summary.completed / summary.total) * 100));

  const doctorRow = overview.data.doctors.find((doctor) => doctor.id === doctorId);
  assert.equal(doctorRow.total, stats.total);
  assert.equal(doctorRow.completed, stats.completed);
  assert.equal(doctorRow.no_show, stats.no_show);
  assert.equal(doctorRow.capacity, 12);
  assert.equal(Number.isInteger(summary.avg_wait_minutes), true);
  assert.equal(summary.avg_wait_minutes >= 0, true);

  assert.equal(overview.data.trend.length, 7);
  assert.equal(overview.data.trend[6].date, dateA);
  assert.equal(overview.data.trend[6].total, stats.total);
});

test('analytics validation and access control', async () => {
  assert.equal((await api('GET', '/analytics/overview?date=2026-02-30', { token: admin })).status, 422);
  assert.equal((await api('GET', '/analytics/overview?date=23-11-2026', { token: admin })).status, 422);
  assert.equal((await api('GET', '/analytics/overview', { token: patients[1].token })).status, 403);
  assert.equal((await api('GET', '/analytics/overview')).status, 401);

  const empty = await api('GET', '/analytics/overview?date=2020-01-01', { token: admin });
  assert.equal(empty.status, 200);
  assert.equal(empty.data.summary.total, 0);
  assert.equal(empty.data.summary.completion_rate, 0);
  assert.ok(empty.data.doctors.length >= 5);
});

// ---------------------------------------------------------------------------
// Database integrity
// ---------------------------------------------------------------------------

test('database integrity: one queue entry per appointment and unique tokens', async () => {
  const duplicates = await helpers.query(
    `SELECT appointment_id, COUNT(*) AS total
       FROM queue_entries GROUP BY appointment_id HAVING total > 1`
  );
  assert.equal(duplicates.length, 0);

  const tokenDuplicates = await helpers.query(
    `SELECT doctor_id, queue_date, token_no, COUNT(*) AS total
       FROM queue_entries GROUP BY doctor_id, queue_date, token_no HAVING total > 1`
  );
  assert.equal(tokenDuplicates.length, 0);

  const orphans = await helpers.query(
    `SELECT q.id FROM queue_entries q
      LEFT JOIN appointments a ON a.id = q.appointment_id
     WHERE a.id IS NULL`
  );
  assert.equal(orphans.length, 0);
});
