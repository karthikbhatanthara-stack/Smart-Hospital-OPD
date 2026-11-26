'use strict';

const { query, queryOne, withTransaction } = require('../db/connection');
const { httpError } = require('../utils/httpError');
const scheduleService = require('./scheduleService');

/**
 * Appointment service.
 *
 * Booking is the one operation where the queue is born: the appointment row and
 * its queue entry (with a daily token) are created in a single transaction so
 * they can never disagree. All availability checks are repeated here — the
 * frontend's greyed-out slots are a convenience, never the rule.
 */

function pad(value) {
  return String(value).padStart(2, '0');
}

/** "YYYY-MM-DD HH:MM:SS" for the server's local clock. */
function nowString() {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

/** Strips milliseconds/T/Z from an ISO timestamp and normalises the separator. */
function normalizeSlotTime(value) {
  const raw = String(value || '').trim().replace('T', ' ');
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(raw)) return `${raw}:00`;
  return raw;
}

/**
 * GET /api/doctors/:id/slots?date=YYYY-MM-DD
 *
 * Returns every session of that day with its generated slots and, for each
 * slot, whether it can still be booked. Reasons: `past`, `booked`, `full`.
 */
async function getDoctorDayAvailability(doctorId, date) {
  const doctor = await queryOne(
    'SELECT id, name, department, is_active FROM doctors WHERE id = ?',
    [doctorId]
  );

  if (!doctor) {
    throw httpError(404, 'DOCTOR_NOT_FOUND', 'That doctor does not exist.');
  }

  const normalizedDoctor = { ...doctor, is_active: Boolean(doctor.is_active) };

  const schedules = await query(
    `SELECT id, doctor_id, date, start_time, end_time, slot_minutes, max_patients
       FROM schedules
      WHERE doctor_id = ? AND date = ?
      ORDER BY start_time ASC`,
    [doctorId, date]
  );

  if (!normalizedDoctor.is_active || schedules.length === 0) {
    return { doctor: normalizedDoctor, date, sessions: [] };
  }

  const booked = await query(
    `SELECT schedule_id, slot_time
       FROM appointments
      WHERE doctor_id = ? AND DATE(slot_time) = ? AND status <> 'cancelled'`,
    [doctorId, date]
  );

  const bookedSlots = new Set(booked.map((row) => String(row.slot_time)));
  const bookedPerSchedule = booked.reduce((counts, row) => {
    counts[row.schedule_id] = (counts[row.schedule_id] || 0) + 1;
    return counts;
  }, {});

  const now = nowString();

  const sessions = schedules.map((schedule) => {
    const slots = scheduleService.generateSlots(schedule);
    const scheduleBooked = bookedPerSchedule[schedule.id] || 0;
    const sessionFull = scheduleBooked >= schedule.max_patients;

    const decorated = slots.map((slot) => {
      let reason = null;
      if (slot.slot_time <= now) reason = 'past';
      else if (bookedSlots.has(slot.slot_time)) reason = 'booked';
      else if (sessionFull) reason = 'full';

      return {
        slot_time: slot.slot_time,
        start: slot.start,
        end: slot.end,
        is_available: reason === null,
        reason
      };
    });

    return {
      id: schedule.id,
      start_time: schedule.start_time,
      end_time: schedule.end_time,
      slot_minutes: schedule.slot_minutes,
      max_patients: schedule.max_patients,
      booked_count: scheduleBooked,
      slots_available: decorated.filter((slot) => slot.is_available).length,
      slots: decorated
    };
  });

  return { doctor: normalizedDoctor, date, sessions };
}

/**
 * POST /api/appointments
 *
 * Steps inside one transaction:
 *   1. lock the doctor row (serialises token assignment for that doctor),
 *   2. lock the schedule and re-check doctor/session/slot/past/capacity,
 *   3. insert the appointment,
 *   4. assign the next token for that doctor and day and insert the queue entry.
 *
 * The unique index on (doctor_id, slot_time) is the final guard if two patients
 * submit the same slot at the same instant.
 */
async function bookAppointment({ patientId, scheduleId, slotTime }) {
  const normalizedSlot = normalizeSlotTime(slotTime);

  return withTransaction(async (connection) => {
    const [scheduleRows] = await connection.execute(
      `SELECT id, doctor_id, date, start_time, end_time, slot_minutes, max_patients
         FROM schedules WHERE id = ? FOR UPDATE`,
      [scheduleId]
    );

    if (scheduleRows.length === 0) {
      throw httpError(404, 'SCHEDULE_NOT_FOUND', 'That OPD session does not exist.');
    }

    const schedule = scheduleRows[0];

    const [doctorRows] = await connection.execute(
      'SELECT id, name, is_active FROM doctors WHERE id = ? FOR UPDATE',
      [schedule.doctor_id]
    );
    const doctor = doctorRows[0];

    if (!doctor || !doctor.is_active) {
      throw httpError(409, 'DOCTOR_UNAVAILABLE', 'This doctor is not accepting bookings.');
    }

    // --- slot validation ---------------------------------------------------
    const [datePart, timePart] = normalizedSlot.split(' ');
    if (!datePart || !timePart) {
      throw httpError(422, 'VALIDATION_ERROR', 'Choose a valid slot.', {
        slot_time: 'Choose an available slot.'
      });
    }

    if (datePart !== String(schedule.date)) {
      throw httpError(422, 'VALIDATION_ERROR', 'That slot is not part of this session.', {
        slot_time: 'Choose a slot from the selected session.'
      });
    }

    const slotMinutes = Number(timePart.slice(0, 2)) * 60 + Number(timePart.slice(3, 5));
    const offset = slotMinutes - scheduleService.timeToMinutes(schedule.start_time);
    const duration =
      scheduleService.timeToMinutes(schedule.end_time) -
      scheduleService.timeToMinutes(schedule.start_time);
    const slotIndex = offset / Number(schedule.slot_minutes);

    const aligned =
      offset >= 0 &&
      offset < duration &&
      Number.isInteger(slotIndex) &&
      slotIndex >= 0 &&
      slotIndex < Number(schedule.max_patients);

    if (!aligned) {
      throw httpError(422, 'VALIDATION_ERROR', 'That time is not a slot of this session.', {
        slot_time: 'Choose one of the slots shown for this session.'
      });
    }

    const [pastRows] = await connection.execute('SELECT ? < NOW() AS is_past', [normalizedSlot]);
    if (Number(pastRows[0].is_past) === 1) {
      throw httpError(422, 'SLOT_IN_PAST', 'That slot has already passed. Please pick a later one.');
    }

    // --- capacity & duplicate checks --------------------------------------
    const [countRows] = await connection.execute(
      `SELECT COUNT(*) AS booked
         FROM appointments
        WHERE schedule_id = ? AND status <> 'cancelled'`,
      [schedule.id]
    );
    if (Number(countRows[0].booked) >= Number(schedule.max_patients)) {
      throw httpError(409, 'SESSION_FULL', 'This OPD session is fully booked.');
    }

    const [existingRows] = await connection.execute(
      `SELECT id FROM appointments
        WHERE doctor_id = ? AND slot_time = ? AND status <> 'cancelled'
        LIMIT 1`,
      [schedule.doctor_id, normalizedSlot]
    );
    if (existingRows.length > 0) {
      throw httpError(409, 'SLOT_TAKEN', 'Someone just booked this slot. Please choose another.');
    }

    let appointmentId;
    try {
      const [result] = await connection.execute(
        `INSERT INTO appointments (patient_id, doctor_id, schedule_id, slot_time, status)
         VALUES (?, ?, ?, ?, 'booked')`,
        [patientId, schedule.doctor_id, schedule.id, normalizedSlot]
      );
      appointmentId = result.insertId;
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') {
        throw httpError(409, 'SLOT_TAKEN', 'Someone just booked this slot. Please choose another.');
      }
      throw error;
    }

    // --- token assignment (unique per doctor per day) ---------------------
    const [tokenRows] = await connection.execute(
      `SELECT COALESCE(MAX(token_no), 0) + 1 AS next_token
         FROM queue_entries
        WHERE doctor_id = ? AND queue_date = ?
        FOR UPDATE`,
      [schedule.doctor_id, schedule.date]
    );
    const tokenNo = Number(tokenRows[0].next_token);

    const [queueResult] = await connection.execute(
      `INSERT INTO queue_entries
         (appointment_id, doctor_id, queue_date, token_no, is_emergency, status, joined_at)
       VALUES (?, ?, ?, ?, 0, 'waiting', NOW())`,
      [appointmentId, schedule.doctor_id, schedule.date, tokenNo]
    );

    return {
      appointmentId,
      queueEntryId: queueResult.insertId,
      tokenNo,
      slotTime: normalizedSlot,
      queueDate: schedule.date,
      doctorId: Number(schedule.doctor_id)
    };
  });
}

/** Shape used by the history endpoint and by booking responses. */
const APPOINTMENT_SELECT = `
  SELECT
    a.id, a.patient_id, a.doctor_id, a.schedule_id, a.slot_time, a.status, a.created_at,
    d.name AS doctor_name, d.department,
    q.id AS queue_entry_id, q.token_no, q.status AS queue_status, q.is_emergency
  FROM appointments a
  JOIN doctors d ON d.id = a.doctor_id
  LEFT JOIN queue_entries q ON q.appointment_id = a.id
`;

async function listPatientAppointments(patientId) {
  const rows = await query(
    `${APPOINTMENT_SELECT}
      WHERE a.patient_id = ?
      ORDER BY a.slot_time DESC`,
    [patientId]
  );

  const now = nowString();
  return rows.map((row) => ({
    ...row,
    is_emergency: row.is_emergency === null ? false : Boolean(row.is_emergency),
    is_past: String(row.slot_time) <= now,
    can_cancel:
      row.status === 'booked' &&
      String(row.slot_time) > now &&
      row.queue_status !== 'in_consultation'
  }));
}

async function findAppointmentForPatient(appointmentId, patientId) {
  const row = await queryOne(`${APPOINTMENT_SELECT} WHERE a.id = ? AND a.patient_id = ?`, [
    appointmentId,
    patientId
  ]);
  return row || null;
}

/**
 * PATCH /api/appointments/:id/cancel
 * Only the owning patient, only a still-booked appointment whose slot has not
 * started. Cancelling the appointment also cancels its queue entry, which frees
 * the slot (the unique index ignores cancelled rows) and removes the patient
 * from the live queue.
 */
async function cancelAppointment({ appointmentId, patientId }) {
  return withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      `SELECT a.id, a.patient_id, a.status, a.slot_time, a.doctor_id, q.status AS queue_status
         FROM appointments a
         LEFT JOIN queue_entries q ON q.appointment_id = a.id
        WHERE a.id = ?
        FOR UPDATE`,
      [appointmentId]
    );

    if (rows.length === 0) {
      throw httpError(404, 'APPOINTMENT_NOT_FOUND', 'That appointment does not exist.');
    }

    const appointment = rows[0];

    // Do not reveal other patients' appointments.
    if (Number(appointment.patient_id) !== Number(patientId)) {
      throw httpError(404, 'APPOINTMENT_NOT_FOUND', 'That appointment does not exist.');
    }

    if (appointment.status !== 'booked') {
      throw httpError(
        409,
        'NOT_CANCELLABLE',
        'Only a confirmed, upcoming appointment can be cancelled.'
      );
    }

    if (appointment.queue_status === 'in_consultation') {
      throw httpError(409, 'NOT_CANCELLABLE', 'The consultation has already started.');
    }

    const [pastRows] = await connection.execute('SELECT ? <= NOW() AS started', [
      appointment.slot_time
    ]);
    if (Number(pastRows[0].started) === 1) {
      throw httpError(409, 'NOT_CANCELLABLE', 'This appointment time has already started.');
    }

    await connection.execute("UPDATE appointments SET status = 'cancelled' WHERE id = ?", [
      appointmentId
    ]);
    await connection.execute(
      "UPDATE queue_entries SET status = 'cancelled' WHERE appointment_id = ?",
      [appointmentId]
    );

    return {
      id: appointmentId,
      doctorId: Number(appointment.doctor_id),
      date: String(appointment.slot_time).slice(0, 10)
    };
  });
}

module.exports = {
  getDoctorDayAvailability,
  bookAppointment,
  listPatientAppointments,
  findAppointmentForPatient,
  cancelAppointment,
  normalizeSlotTime,
  nowString
};
