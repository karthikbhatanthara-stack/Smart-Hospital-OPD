'use strict';

const { query, queryOne, withTransaction } = require('../db/connection');
const { httpError } = require('../utils/httpError');
const queueConfig = require('../config/queueConfig');

/**
 * Schedule service.
 *
 * A schedule is one OPD session (doctor + date + start/end time). Bookable
 * slots are generated from it, so all slot maths lives here and is reused by
 * appointment booking in Phase 3. Writes run inside transactions and lock the
 * doctor row so two admins cannot create overlapping sessions at the same time.
 */

// ------------------------------- time helpers ------------------------------
function timeToMinutes(time) {
  const [hours, minutes] = String(time).split(':').map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

function slotCountFor(schedule) {
  const duration = timeToMinutes(schedule.end_time) - timeToMinutes(schedule.start_time);
  if (duration <= 0) return 0;
  return Math.floor(duration / schedule.slot_minutes);
}

/**
 * Generates the bookable slots of a schedule, oldest first.
 * The number of slots is limited by both the session length and max_patients.
 *
 * @returns {Array<{start: string, end: string, slot_time: string}>}
 *          `slot_time` is a MySQL DATETIME string ("YYYY-MM-DD HH:MM:SS").
 */
function generateSlots(schedule) {
  const slots = [];
  const startMinutes = timeToMinutes(schedule.start_time);
  const totalSlots = Math.min(slotCountFor(schedule), schedule.max_patients);

  for (let index = 0; index < totalSlots; index += 1) {
    const slotStart = startMinutes + index * schedule.slot_minutes;
    slots.push({
      start: minutesToTime(slotStart),
      end: minutesToTime(slotStart + schedule.slot_minutes),
      slot_time: `${schedule.date} ${minutesToTime(slotStart)}:00`
    });
  }

  return slots;
}

// -------------------------------- reading ----------------------------------
const SCHEDULE_SELECT = `
  SELECT
    s.id, s.doctor_id, s.date, s.start_time, s.end_time, s.slot_minutes, s.max_patients,
    d.name AS doctor_name, d.department, d.is_active AS doctor_is_active,
    (SELECT COUNT(*) FROM appointments a
      WHERE a.schedule_id = s.id AND a.status <> 'cancelled') AS booked_count
  FROM schedules s
  JOIN doctors d ON d.id = s.doctor_id
`;

function decorate(schedule) {
  return {
    ...schedule,
    booked_count: Number(schedule.booked_count),
    slot_count: slotCountFor(schedule)
  };
}

/**
 * Lists schedules for one doctor. With a date, only that day is returned;
 * without one, every upcoming session (today onward) is returned.
 */
async function listSchedulesForDoctor(doctorId, date) {
  const params = [doctorId];
  let dateClause = '';

  if (date) {
    dateClause = 'AND s.date = ?';
    params.push(date);
  } else {
    // The no-date listing is documented as "upcoming sessions".
    dateClause = 'AND s.date >= CURDATE()';
  }

  const rows = await query(
    `${SCHEDULE_SELECT}
     WHERE s.doctor_id = ? ${dateClause}
     ORDER BY s.date ASC, s.start_time ASC
     LIMIT 200`,
    params
  );

  return rows.map(decorate);
}

async function findScheduleById(id) {
  const row = await queryOne(`${SCHEDULE_SELECT} WHERE s.id = ?`, [id]);
  return row ? decorate(row) : null;
}

/** Schedules a patient may book: the doctor must still be active. */
async function listBookableSchedules(doctorId, date) {
  const rows = await query(
    `${SCHEDULE_SELECT}
     WHERE s.doctor_id = ? AND s.date = ? AND d.is_active = 1
     ORDER BY s.start_time ASC`,
    [doctorId, date]
  );
  return rows.map(decorate);
}

// -------------------------------- writing ----------------------------------
async function assertNoOverlap(connection, { doctorId, date, startTime, endTime, excludeId }) {
  const [rows] = await connection.execute(
    `SELECT id, start_time, end_time
       FROM schedules
      WHERE doctor_id = ? AND date = ?
        AND id <> ?
        AND start_time < ? AND end_time > ?
      LIMIT 1`,
    [doctorId, date, excludeId || 0, endTime, startTime]
  );

  if (rows.length > 0) {
    throw httpError(
      409,
      'SCHEDULE_OVERLAP',
      `This doctor already has a session from ${String(rows[0].start_time).slice(0, 5)} to ${String(
        rows[0].end_time
      ).slice(0, 5)} on that date.`
    );
  }
}

async function lockDoctor(connection, doctorId) {
  const [rows] = await connection.execute(
    'SELECT id, is_active FROM doctors WHERE id = ? FOR UPDATE',
    [doctorId]
  );
  if (rows.length === 0) {
    throw httpError(404, 'DOCTOR_NOT_FOUND', 'That doctor does not exist.');
  }
  return rows[0];
}

/**
 * Cross-field checks shared by create and update: the date cannot be in the
 * past, the window must contain at least one slot, and the patient limit can
 * never exceed the number of slots the session actually offers.
 */
function assertValidShape({ date, startTime, endTime, slotMinutes, maxPatients }) {
  const today = new Date();
  const todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
    today.getDate()
  ).padStart(2, '0')}`;

  if (date < todayIso) {
    throw httpError(422, 'VALIDATION_ERROR', 'Schedules cannot be created in the past.', {
      date: 'Choose today or a future date.'
    });
  }

  const duration = timeToMinutes(endTime) - timeToMinutes(startTime);
  if (duration <= 0) {
    throw httpError(422, 'VALIDATION_ERROR', 'End time must be after start time.', {
      end_time: 'End time must be after the start time.'
    });
  }

  const slots = Math.floor(duration / Number(slotMinutes));
  if (slots < 1) {
    throw httpError(422, 'VALIDATION_ERROR', 'The session is shorter than one slot.', {
      slot_minutes: `A ${duration}-minute session cannot fit a ${slotMinutes}-minute slot.`
    });
  }

  if (Number(maxPatients) > slots) {
    throw httpError(
      422,
      'VALIDATION_ERROR',
      `This session only has ${slots} slot(s), so the patient limit cannot be ${maxPatients}.`,
      { max_patients: `Maximum ${slots} for a ${duration}-minute session with ${slotMinutes}-minute slots.` }
    );
  }
}

async function createSchedule({ doctorId, date, startTime, endTime, slotMinutes, maxPatients }) {
  assertValidShape({ date, startTime, endTime, slotMinutes, maxPatients });

  return withTransaction(async (connection) => {
    await lockDoctor(connection, doctorId);
    await assertNoOverlap(connection, { doctorId, date, startTime, endTime });

    const [result] = await connection.execute(
      `INSERT INTO schedules (doctor_id, date, start_time, end_time, slot_minutes, max_patients)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [doctorId, date, startTime, endTime, slotMinutes, maxPatients]
    );

    return result.insertId;
  });
}

async function updateSchedule(id, changes) {
  return withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      `SELECT id, doctor_id, date, start_time, end_time, slot_minutes, max_patients
         FROM schedules WHERE id = ? FOR UPDATE`,
      [id]
    );

    if (rows.length === 0) {
      throw httpError(404, 'SCHEDULE_NOT_FOUND', 'That schedule does not exist.');
    }

    const current = rows[0];
    await lockDoctor(connection, current.doctor_id);

    const next = {
      date: changes.date ?? current.date,
      startTime: changes.startTime ?? current.start_time,
      endTime: changes.endTime ?? current.end_time,
      slotMinutes: changes.slotMinutes ?? current.slot_minutes,
      maxPatients: changes.maxPatients ?? current.max_patients
    };

    assertValidShape({
      date: next.date,
      startTime: next.startTime,
      endTime: next.endTime,
      slotMinutes: next.slotMinutes,
      maxPatients: next.maxPatients
    });

    const structuralChange =
      next.date !== current.date ||
      next.startTime !== current.start_time ||
      next.endTime !== current.end_time ||
      Number(next.slotMinutes) !== Number(current.slot_minutes);

    // Appointments store an absolute slot_time, so the session's shape can only
    // change while nothing is booked into it.
    const [bookedRows] = await connection.execute(
      `SELECT COUNT(*) AS booked
         FROM appointments
        WHERE schedule_id = ? AND status <> 'cancelled'`,
      [id]
    );
    const booked = Number(bookedRows[0].booked);

    if (structuralChange && booked > 0) {
      throw httpError(
        409,
        'SCHEDULE_HAS_APPOINTMENTS',
        `${booked} appointment(s) are already booked into this session, so its date and times cannot change. You can still update the patient limit.`
      );
    }

    if (Number(next.maxPatients) < booked) {
      throw httpError(
        409,
        'CAPACITY_BELOW_BOOKED',
        `The patient limit cannot be lower than the ${booked} appointment(s) already booked.`
      );
    }

    if (structuralChange) {
      await assertNoOverlap(connection, {
        doctorId: current.doctor_id,
        date: next.date,
        startTime: next.startTime,
        endTime: next.endTime,
        excludeId: id
      });
    }

    await connection.execute(
      `UPDATE schedules
          SET date = ?, start_time = ?, end_time = ?, slot_minutes = ?, max_patients = ?
        WHERE id = ?`,
      [next.date, next.startTime, next.endTime, next.slotMinutes, next.maxPatients, id]
    );

    return id;
  });
}

async function deleteSchedule(id) {
  return withTransaction(async (connection) => {
    const [rows] = await connection.execute(
      'SELECT id, doctor_id FROM schedules WHERE id = ? FOR UPDATE',
      [id]
    );

    if (rows.length === 0) {
      throw httpError(404, 'SCHEDULE_NOT_FOUND', 'That schedule does not exist.');
    }

    const [bookedRows] = await connection.execute(
      `SELECT COUNT(*) AS booked
         FROM appointments
        WHERE schedule_id = ? AND status <> 'cancelled'`,
      [id]
    );
    const booked = Number(bookedRows[0].booked);

    if (booked > 0) {
      throw httpError(
        409,
        'SCHEDULE_HAS_APPOINTMENTS',
        `${booked} appointment(s) are booked into this session, so it cannot be deleted.`
      );
    }

    await connection.execute('DELETE FROM schedules WHERE id = ?', [id]);
    return id;
  });
}

module.exports = {
  generateSlots,
  slotCountFor,
  timeToMinutes,
  minutesToTime,
  listSchedulesForDoctor,
  listBookableSchedules,
  findScheduleById,
  createSchedule,
  updateSchedule,
  deleteSchedule,
  schedulingWindowDays: queueConfig.booking.maxDaysAhead
};
