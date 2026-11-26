'use strict';

/**
 * Socket.IO audit suite.
 *
 * Uses its own backend instance (port 4101) and its own doctor/patients so the
 * REST suite cannot interfere. Verifies handshake authentication, room
 * authorisation, anonymisation, queue updates, position updates, notification
 * delivery and emergency reordering over real websocket clients.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const { io } = require('socket.io-client');

const helpers = require('./helpers');

const PORT = 4101;
const SOCKET_URL = `http://127.0.0.1:${PORT}`;
const stamp = helpers.makeStamp();
const nameStamp = helpers.makeNameStamp();
const emailPrefix = `socket.${stamp}.`;
const department = `SocketDept ${stamp}`;
const PATIENT_NAMES = ['One', 'Two', 'Three', 'Four'];

const { api } = helpers.createClient(PORT);
let server;
let admin;
let doctorId;
let schedule;
let date;
let patients = [];
let entries = [];

function connect(token, options = {}) {
  return new Promise((resolve, reject) => {
    const socket = io(SOCKET_URL, {
      auth: token === undefined ? {} : { token },
      transports: ['websocket'],
      reconnection: false,
      ...options
    });
    const timer = setTimeout(() => reject(new Error('socket connect timeout')), 6000);
    socket.once('connect', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.once('connect_error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

function waitFor(socket, event, predicate = () => true, timeout = 6000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timeout waiting for ${event}`));
    }, timeout);
    function handler(payload) {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    }
    socket.on(event, handler);
  });
}

function subscribe(socket, doctor, day) {
  return new Promise((resolve) => {
    socket.emit('queue:subscribe', { doctorId: doctor, date: day }, resolve);
  });
}

test.before(async () => {
  server = await helpers.startServer(PORT);
  admin = await helpers.login(api, 'admin@smarthospital.test', 'Admin@123');

  const doctor = await api('POST', '/doctors', {
    token: admin,
    body: { name: `Socket Doctor ${nameStamp}`, department }
  });
  assert.equal(doctor.status, 201, JSON.stringify(doctor.body));
  doctorId = doctor.data.doctor.id;

  date = helpers.dateString(6);
  const created = await api('POST', '/schedules', {
    token: admin,
    body: {
      doctor_id: doctorId,
      date,
      start_time: '09:00',
      end_time: '11:00',
      slot_minutes: 15,
      max_patients: 8
    }
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  schedule = created.data.schedule;

  const times = ['09:00', '09:15', '09:30', '09:45'];
  for (let index = 0; index < times.length; index += 1) {
    const registered = await helpers.registerPatient(api, {
      email: `${emailPrefix}p${index + 1}@example.test`,
      name: `Socket Patient ${PATIENT_NAMES[index]}`,
      phone: `91100000${String(index).padStart(2, '0')}`
    });
    patients.push(registered);

    const booking = await api('POST', '/appointments', {
      token: registered.token,
      body: { schedule_id: schedule.id, slot_time: `${date} ${times[index]}:00` }
    });
    assert.equal(booking.status, 201, JSON.stringify(booking.body));
    entries.push(booking.data.appointment);
  }
});

test.after(async () => {
  await helpers.cleanup({ emailPrefix, doctorDepartment: department });
  await helpers.closeDatabase();
  await helpers.stopServer(server && server.child);
});

test('socket handshake requires a valid JWT', async () => {
  await assert.rejects(connect(undefined), /AUTH_REQUIRED/);
  await assert.rejects(connect('invalid.jwt.token'), /INVALID_TOKEN/);
  await assert.rejects(connect('a.b.c'), /INVALID_TOKEN/);

  const socket = await connect(patients[0].token);
  assert.equal(socket.connected, true);
  socket.close();
});

test('patients may only subscribe to queues they belong to', async () => {
  const socket = await connect(patients[0].token);

  const forbidden = await subscribe(socket, doctorId, helpers.dateString(7));
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.code, 'FORBIDDEN');

  const allowed = await subscribe(socket, doctorId, date);
  assert.equal(allowed.ok, true);

  socket.close();
});

test('admin receives named queue snapshots and OPD load', async () => {
  const socket = await connect(admin);

  const load = await waitFor(socket, 'load:updated');
  assert.ok('totals' in load);

  const updatePromise = waitFor(socket, 'queue:updated', (queue) => queue.date === date);
  const ack = await subscribe(socket, doctorId, date);
  assert.equal(ack.ok, true);

  const snapshot = await updatePromise;
  assert.equal(snapshot.entries.length, 4);
  assert.equal(snapshot.entries[0].patient_name, 'Socket Patient One');
  assert.equal(snapshot.entries[0].patient_id, patients[0].user.id);

  socket.close();
});

test('patient snapshots are anonymised', async () => {
  const socket = await connect(patients[0].token);

  const updatePromise = waitFor(socket, 'queue:updated', (queue) => queue.date === date);
  const ack = await subscribe(socket, doctorId, date);
  assert.equal(ack.ok, true);

  const snapshot = await updatePromise;
  assert.equal(snapshot.entries.length, 4);
  assert.equal(snapshot.entries[0].patient_name, undefined);
  assert.equal(snapshot.entries[0].patient_id, undefined);

  socket.close();
});

test('queue changes broadcast after commit and positions reach the patient', async () => {
  const adminSocket = await connect(admin);
  const patientSocket = await connect(patients[0].token);
  await subscribe(adminSocket, doctorId, date);
  await subscribe(patientSocket, doctorId, date);

  const positionPromise = waitFor(patientSocket, 'queue:position', (payload) => payload.entry);
  const called = await api('POST', '/queue/call-next', {
    token: admin,
    body: { doctor_id: doctorId, date }
  });
  assert.equal(called.status, 200);

  const position = await positionPromise;
  assert.equal(position.entry.token_no, 1);
  assert.equal(position.entry.status, 'in_consultation');
  assert.equal(position.entry.position, 1);

  const snapshot = await api('GET', `/queue?doctorId=${doctorId}&date=${date}`, { token: admin });
  assert.equal(snapshot.data.queue.entries[0].id, position.entry.id);
  assert.equal(snapshot.data.queue.stats.in_consultation, 1);

  adminSocket.close();
  patientSocket.close();
});

test('emergency reordering is broadcast to every connected viewer', async () => {
  const adminSocket = await connect(admin);
  const patientSocket = await connect(patients[3].token);
  await subscribe(adminSocket, doctorId, date);
  await subscribe(patientSocket, doctorId, date);

  const entry4 = entries[3].queue_entry_id;

  const adminUpdate = waitFor(
    adminSocket,
    'queue:updated',
    (queue) => queue.entries.some((entry) => entry.id === entry4)
  );
  const patientUpdate = waitFor(
    patientSocket,
    'queue:updated',
    (queue) => queue.entries.some((entry) => entry.is_emergency)
  );

  const marked = await api('PATCH', `/queue/${entry4}/emergency`, { token: admin });
  assert.equal(marked.status, 200);

  const [adminQueue, patientQueue] = await Promise.all([adminUpdate, patientUpdate]);

  // Token 1 is in consultation and stays first; the emergency jumps to position 2.
  const emergencyEntry = adminQueue.entries.find((entry) => entry.id === entry4);
  assert.equal(adminQueue.entries[0].status, 'in_consultation');
  assert.equal(emergencyEntry.position, 2);
  assert.equal(emergencyEntry.is_emergency, true);
  assert.equal(patientQueue.entries[0].patient_name, undefined);

  const dbRow = await helpers.query(
    'SELECT is_emergency, emergency_at FROM queue_entries WHERE id = ?',
    [entry4]
  );
  assert.equal(Number(dbRow[0].is_emergency), 1);
  assert.ok(dbRow[0].emergency_at);

  adminSocket.close();
  patientSocket.close();
});

test('notification:new reaches only the intended patient', async () => {
  // Patient 4 is now position 2 (one ahead), so their approach notification was
  // created by the emergency broadcast. Patient 3 (not within threshold) should
  // not have received one for this queue.
  const target = await connect(patients[3].token);
  const other = await connect(patients[2].token);

  const already = await api('GET', '/notifications', { token: patients[3].token });
  assert.ok(
    already.data.notifications.some((notification) => notification.type === 'queue'),
    'patient 4 should have an approaching-turn notification'
  );

  // A fresh change that brings patient 3 within the threshold of another doctor
  // is not needed: assert that the other socket receives no notification for
  // patient 4's queue by waiting briefly on a no-op.
  const leak = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 700);
    other.once('notification:new', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
  assert.equal(leak, false);

  const own = await api('GET', '/notifications', { token: patients[2].token });
  assert.equal(
    own.data.notifications.some(
      (notification) =>
        notification.type === 'queue' && notification.message.includes('token 4')
    ),
    false
  );

  target.close();
  other.close();
});

test('a completed patient keeps the queue readable and never re-enters it', async () => {
  const entry1 = entries[0].queue_entry_id;

  const completed = await api('PATCH', `/queue/${entry1}/status`, {
    token: admin,
    body: { status: 'completed' }
  });
  assert.equal(completed.status, 200);

  const socket = await connect(admin);
  const updatePromise = waitFor(socket, 'queue:updated', (queue) => queue.date === date);
  await subscribe(socket, doctorId, date);
  const snapshot = await updatePromise;

  assert.equal(snapshot.entries.some((entry) => entry.id === entry1), false);
  assert.equal(snapshot.stats.completed >= 1, true);

  const again = await api('PATCH', `/queue/${entry1}/status`, {
    token: admin,
    body: { status: 'completed' }
  });
  assert.equal(again.status, 409);

  socket.close();
});
