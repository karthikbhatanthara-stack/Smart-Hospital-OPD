'use strict';

const { query, queryOne, withTransaction } = require('../db/connection');
const { httpError } = require('../utils/httpError');
const queueConfig = require('../config/queueConfig');

/**
 * Queue service — the single home of queue ordering and position maths.
 *
 * Ordering rule (see queueConfig.ordering):
 *   1. the patient currently in consultation is shown first,
 *   2. emergency patients next, oldest emergency first,
 *   3. everyone else by token number.
 *
 * Positions and waiting estimates always describe the *active* queue only
 * (`waiting` + `in_consultation`). Completed, cancelled and no-show entries stay
 * in the table for history but never occupy a position.
 */

const ACTIVE_PLACEHOLDERS = queueConfig.activeStatuses.map(() => '?').join(', ');

const QUEUE_ORDER = `
  ORDER BY (q.status = 'in_consultation') DESC,
           q.is_emergency DESC,
           q.emergency_at ASC,
           q.token_no ASC
`;

function pad(value) {
  return String(value).padStart(2, '0');
}

function todayString() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function nowString() {
  const now = new Date();
  return `${todayString()} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(
    now.getSeconds()
  )}`;
}

function toStat(value) {
  return Number(value || 0);
}

/**
 * Full ordered queue for one doctor and day, with per-entry position and
 * estimated wait, plus the day's counts.
 *
 * @param {number} doctorId
 * @param {string} date YYYY-MM-DD
 * @param {{includePatientNames?: boolean}} options
 */
async function getQueueSnapshot(doctorId, date, { includePatientNames = true } = {}) {
  const doctor = await queryOne(
    'SELECT id, name, department, is_active FROM doctors WHERE id = ?',
    [doctorId]
  );

  if (!doctor) {
    throw httpError(404, 'DOCTOR_NOT_FOUND', 'That doctor does not exist.');
  }

  const rows = await query(
    `SELECT
        q.id, q.token_no, q.is_emergency, q.emergency_at, q.status,
        q.joined_at, q.called_at, q.completed_at, q.queue_date,
        a.id AS appointment_id, a.slot_time,
        u.id AS patient_id, u.name AS patient_name
      FROM queue_entries q
      JOIN appointments a ON a.id = q.appointment_id
      JOIN users u ON u.id = a.patient_id
      WHERE q.doctor_id = ? AND q.queue_date = ?
        AND q.status IN (${ACTIVE_PLACEHOLDERS})
      ${QUEUE_ORDER}`,
    [doctorId, date, ...queueConfig.activeStatuses]
  );

  const statsRow = await queryOne(
    `SELECT
        COUNT(*) AS total,
        COALESCE(SUM(status = 'waiting'), 0) AS waiting,
        COALESCE(SUM(status = 'in_consultation'), 0) AS in_consultation,
        COALESCE(SUM(status = 'completed'), 0) AS completed,
        COALESCE(SUM(status = 'no_show'), 0) AS no_show,
        COALESCE(SUM(status = 'cancelled'), 0) AS cancelled,
        COALESCE(SUM(is_emergency = 1 AND status IN ('waiting', 'in_consultation')), 0) AS emergency
      FROM queue_entries
      WHERE doctor_id = ? AND queue_date = ?`,
    [doctorId, date]
  );

  const averageMinutes = queueConfig.averageConsultationMinutes;

  const entries = rows.map((row, index) => {
    const entry = {
      id: row.id,
      token_no: row.token_no,
      appointment_id: row.appointment_id,
      slot_time: row.slot_time,
      position: index + 1,
      patients_ahead: index,
      // Emergency patients jump the waiting list, so their estimate uses their
      // actual position rather than their token number.
      estimated_wait_minutes: index * averageMinutes,
      status: row.status,
      is_emergency: Boolean(row.is_emergency),
      emergency_at: row.emergency_at,
      joined_at: row.joined_at,
      called_at: row.called_at,
      completed_at: row.completed_at
    };

    if (includePatientNames) {
      entry.patient_id = row.patient_id;
      entry.patient_name = row.patient_name;
    }

    return entry;
  });

  return {
    doctor: { ...doctor, is_active: Boolean(doctor.is_active) },
    date,
    entries,
    stats: {
      total: toStat(statsRow.total),
      waiting: toStat(statsRow.waiting),
      in_consultation: toStat(statsRow.in_consultation),
      completed: toStat(statsRow.completed),
      no_show: toStat(statsRow.no_show),
      cancelled: toStat(statsRow.cancelled),
      emergency: toStat(statsRow.emergency)
    },
    average_consultation_minutes: averageMinutes,
    notification_threshold: queueConfig.notificationThreshold,
    updated_at: nowString()
  };
}

/**
 * Today's queue status for one patient. Positions are taken from the same
 * ordered snapshot the admin sees, so both sides always agree.
 */
async function getPatientQueueStatus(patientId) {
  const date = todayString();

  const rows = await query(
    `SELECT
        q.id, q.token_no, q.is_emergency, q.emergency_at, q.status,
        q.joined_at, q.called_at, q.completed_at, q.queue_date,
        a.id AS appointment_id, a.slot_time, a.status AS appointment_status,
        d.id AS doctor_id, d.name AS doctor_name, d.department
      FROM queue_entries q
      JOIN appointments a ON a.id = q.appointment_id
      JOIN doctors d ON d.id = q.doctor_id
      WHERE a.patient_id = ? AND q.queue_date = ?
      ORDER BY q.joined_at ASC`,
    [patientId, date]
  );

  // One snapshot per doctor for the day is enough to locate every entry.
  const snapshots = new Map();
  for (const row of rows) {
    if (!queueConfig.activeStatuses.includes(row.status)) continue;
    if (!snapshots.has(row.doctor_id)) {
      snapshots.set(
        row.doctor_id,
        await getQueueSnapshot(row.doctor_id, row.queue_date, { includePatientNames: false })
      );
    }
  }

  const entries = rows.map((row) => {
    const snapshot = snapshots.get(row.doctor_id);
    const activeEntry = snapshot
      ? snapshot.entries.find((entry) => Number(entry.id) === Number(row.id))
      : null;

    return {
      id: row.id,
      token_no: row.token_no,
      doctor_id: row.doctor_id,
      doctor_name: row.doctor_name,
      department: row.department,
      appointment_id: row.appointment_id,
      appointment_status: row.appointment_status,
      slot_time: row.slot_time,
      queue_date: row.queue_date,
      status: row.status,
      is_emergency: Boolean(row.is_emergency),
      joined_at: row.joined_at,
      called_at: row.called_at,
      completed_at: row.completed_at,
      position: activeEntry ? activeEntry.position : null,
      patients_ahead: activeEntry ? activeEntry.patients_ahead : null,
      estimated_wait_minutes: activeEntry ? activeEntry.estimated_wait_minutes : null,
      is_active: queueConfig.activeStatuses.includes(row.status)
    };
  });

  return {
    date,
    entries,
    active_count: entries.filter((entry) => entry.is_active).length,
    average_consultation_minutes: queueConfig.averageConsultationMinutes,
    updated_at: nowString()
  };
}

/** Hospital-wide OPD load for a day, including a per-doctor breakdown. */
async function getOpdLoad(date) {
  const totals = await queryOne(
    `SELECT
        COUNT(*) AS total,
        COALESCE(SUM(status = 'waiting'), 0) AS waiting,
        COALESCE(SUM(status = 'in_consultation'), 0) AS in_consultation,
        COALESCE(SUM(status = 'completed'), 0) AS completed,
        COALESCE(SUM(status = 'no_show'), 0) AS no_show,
        COALESCE(SUM(is_emergency = 1 AND status IN ('waiting', 'in_consultation')), 0) AS emergency
      FROM queue_entries
      WHERE queue_date = ?`,
    [date]
  );

  const doctors = await query(
    `SELECT
        d.id, d.name, d.department,
        COUNT(q.id) AS total,
        COALESCE(SUM(q.status = 'waiting'), 0) AS waiting,
        COALESCE(SUM(q.status = 'in_consultation'), 0) AS in_consultation,
        COALESCE(SUM(q.status = 'completed'), 0) AS completed
      FROM queue_entries q
      JOIN doctors d ON d.id = q.doctor_id
      WHERE q.queue_date = ?
      GROUP BY d.id, d.name, d.department
      ORDER BY d.name ASC`,
    [date]
  );

  return {
    date,
    totals: {
      total: toStat(totals.total),
      waiting: toStat(totals.waiting),
      in_consultation: toStat(totals.in_consultation),
      completed: toStat(totals.completed),
      no_show: toStat(totals.no_show),
      emergency: toStat(totals.emergency)
    },
    doctors: doctors.map((row) => ({
      ...row,
      total: toStat(row.total),
      waiting: toStat(row.waiting),
      in_consultation: toStat(row.in_consultation),
      completed: toStat(row.completed)
    })),
    updated_at: nowString()
  };
}

/**
 * POST /api/queue/call-next
 *
 * The doctor row is locked first, which serialises call-next for that doctor:
 * two admins clicking at the same moment cannot both get the same patient.
 * A patient must finish consultation before the next token is called.
 */
async function callNext({ doctorId, date }) {
  return withTransaction(async (connection) => {
    const [doctorRows] = await connection.execute(
      'SELECT id, name FROM doctors WHERE id = ? FOR UPDATE',
      [doctorId]
    );

    if (doctorRows.length === 0) {
      throw httpError(404, 'DOCTOR_NOT_FOUND', 'That doctor does not exist.');
    }

    const [currentRows] = await connection.execute(
      `SELECT id, token_no FROM queue_entries
        WHERE doctor_id = ? AND queue_date = ? AND status = 'in_consultation'
        LIMIT 1
        FOR UPDATE`,
      [doctorId, date]
    );

    if (currentRows.length > 0) {
      throw httpError(
        409,
        'CONSULTATION_IN_PROGRESS',
        `Token ${currentRows[0].token_no} is still in consultation. Mark it completed first.`,
        { entryId: currentRows[0].id, tokenNo: currentRows[0].token_no }
      );
    }

    // Emergency first, oldest emergency first, then lowest token.
    const [nextRows] = await connection.execute(
      `SELECT id, token_no FROM queue_entries
        WHERE doctor_id = ? AND queue_date = ? AND status = 'waiting'
        ORDER BY is_emergency DESC, emergency_at ASC, token_no ASC
        LIMIT 1
        FOR UPDATE`,
      [doctorId, date]
    );

    if (nextRows.length === 0) {
      throw httpError(409, 'QUEUE_EMPTY', 'No patients are waiting in this queue.');
    }

    await connection.execute(
      `UPDATE queue_entries
          SET status = 'in_consultation', called_at = NOW()
        WHERE id = ?`,
      [nextRows[0].id]
    );

    const [patientRows] = await connection.execute(
      `SELECT u.name
         FROM queue_entries q
         JOIN appointments a ON a.id = q.appointment_id
         JOIN users u ON u.id = a.patient_id
        WHERE q.id = ?`,
      [nextRows[0].id]
    );

    return {
      entryId: Number(nextRows[0].id),
      tokenNo: Number(nextRows[0].token_no),
      doctorId: Number(doctorId),
      doctorName: String(doctorRows[0].name),
      patientName: patientRows.length > 0 ? String(patientRows[0].name) : null,
      date
    };
  });
}

const ALLOWED_TRANSITIONS = {
  waiting: ['no_show', 'cancelled'],
  in_consultation: ['completed']
};

/**
 * PATCH /api/queue/:id/emergency
 *
 * Marks a waiting patient as an emergency. `emergency_at` is the ordering key
 * for priority patients, so the queue re-sorts immediately (newest emergency
 * goes behind older emergencies but ahead of every normal patient). Positions
 * and estimates are not stored anywhere — they are derived from this order, so
 * every client recalculates them from the next snapshot.
 */
async function markEntryEmergency(entryId) {
  return withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      `SELECT id, appointment_id, doctor_id, queue_date, token_no, status, is_emergency
         FROM queue_entries WHERE id = ? FOR UPDATE`,
      [entryId]
    );

    if (rows.length === 0) {
      throw httpError(404, 'QUEUE_ENTRY_NOT_FOUND', 'That queue entry does not exist.');
    }

    const entry = rows[0];

    if (entry.is_emergency) {
      throw httpError(409, 'ALREADY_EMERGENCY', 'This patient is already marked as an emergency.');
    }

    if (entry.status !== 'waiting') {
      throw httpError(
        409,
        'NOT_WAITING',
        'Only a patient who is still waiting can be marked as an emergency.'
      );
    }

    await connection.execute(
      `UPDATE queue_entries
          SET is_emergency = 1, emergency_at = NOW()
        WHERE id = ?`,
      [entryId]
    );

    const [names] = await connection.execute(
      `SELECT u.name AS patient_name, d.name AS doctor_name
         FROM appointments a
         JOIN users u ON u.id = a.patient_id
         JOIN doctors d ON d.id = a.doctor_id
        WHERE a.id = ?`,
      [entry.appointment_id]
    );

    return {
      entryId: Number(entry.id),
      tokenNo: Number(entry.token_no),
      doctorId: Number(entry.doctor_id),
      doctorName: names.length > 0 ? String(names[0].doctor_name) : null,
      patientName: names.length > 0 ? String(names[0].patient_name) : null,
      date: String(entry.queue_date)
    };
  });
}

/**
 * PATCH /api/queue/:id/status
 * Only transitions that make sense are accepted; the appointment row is kept in
 * sync because it owns the slot.
 */
async function updateEntryStatus({ entryId, nextStatus }) {
  return withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      `SELECT id, appointment_id, doctor_id, queue_date, token_no, status
         FROM queue_entries WHERE id = ? FOR UPDATE`,
      [entryId]
    );

    if (rows.length === 0) {
      throw httpError(404, 'QUEUE_ENTRY_NOT_FOUND', 'That queue entry does not exist.');
    }

    const entry = rows[0];
    const allowed = ALLOWED_TRANSITIONS[entry.status] || [];

    if (!allowed.includes(nextStatus)) {
      throw httpError(
        409,
        'INVALID_STATUS_TRANSITION',
        `A patient who is "${entry.status.replace('_', ' ')}" cannot be marked "${nextStatus.replace(
          '_',
          ' '
        )}".`
      );
    }

    await connection.execute(
      `UPDATE queue_entries
          SET status = ?, completed_at = ${nextStatus === 'completed' ? 'NOW()' : 'NULL'}
        WHERE id = ?`,
      [nextStatus, entryId]
    );

    const appointmentStatus =
      nextStatus === 'completed' ? 'completed' : nextStatus === 'no_show' ? 'no_show' : 'cancelled';

    await connection.execute('UPDATE appointments SET status = ? WHERE id = ?', [
      appointmentStatus,
      entry.appointment_id
    ]);

    const [names] = await connection.execute(
      `SELECT u.name AS patient_name, d.name AS doctor_name
         FROM appointments a
         JOIN users u ON u.id = a.patient_id
         JOIN doctors d ON d.id = a.doctor_id
        WHERE a.id = ?`,
      [entry.appointment_id]
    );

    return {
      entryId: Number(entry.id),
      tokenNo: Number(entry.token_no),
      doctorId: Number(entry.doctor_id),
      doctorName: names.length > 0 ? String(names[0].doctor_name) : null,
      patientName: names.length > 0 ? String(names[0].patient_name) : null,
      date: String(entry.queue_date),
      status: nextStatus
    };
  });
}

module.exports = {
  getQueueSnapshot,
  getPatientQueueStatus,
  getOpdLoad,
  callNext,
  updateEntryStatus,
  markEntryEmergency,
  todayString
};
