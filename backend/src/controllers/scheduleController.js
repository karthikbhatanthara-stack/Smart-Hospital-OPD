'use strict';

const { queryOne } = require('../db/connection');
const { httpError } = require('../utils/httpError');
const { parsePositiveInt } = require('../utils/parsePositiveInt');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../middleware/error');
const scheduleService = require('../services/scheduleService');

function parseId(value, label) {
  return parsePositiveInt(value, label);
}

/**
 * GET /api/doctors/:id/schedules?date=YYYY-MM-DD
 * Public: returns schedules and their booked/slot counts. The date filter is
 * optional — without it every upcoming session is returned.
 */
const listDoctorSchedules = asyncHandler(async (req, res) => {
  const doctorId = parseId(req.params.id, 'doctor');

  const doctor = await queryOne(
    'SELECT id, name, department, is_active FROM doctors WHERE id = ?',
    [doctorId]
  );
  if (!doctor) {
    throw httpError(404, 'DOCTOR_NOT_FOUND', 'That doctor does not exist.');
  }

  const schedules = await scheduleService.listSchedulesForDoctor(doctorId, req.query.date || null);

  return sendSuccess(res, {
    doctor: { ...doctor, is_active: Boolean(doctor.is_active) },
    schedules
  });
});

/**
 * POST /api/schedules (admin)
 */
const createSchedule = asyncHandler(async (req, res) => {
  const scheduleId = await scheduleService.createSchedule({
    doctorId: Number(req.body.doctor_id),
    date: req.body.date,
    startTime: req.body.start_time,
    endTime: req.body.end_time,
    slotMinutes: Number(req.body.slot_minutes),
    maxPatients: Number(req.body.max_patients)
  });

  const schedule = await scheduleService.findScheduleById(scheduleId);
  return sendSuccess(res, { schedule }, 201);
});

/**
 * PUT /api/schedules/:id (admin)
 */
const updateSchedule = asyncHandler(async (req, res) => {
  const scheduleId = parseId(req.params.id, 'schedule');

  await scheduleService.updateSchedule(scheduleId, {
    date: req.body.date,
    startTime: req.body.start_time,
    endTime: req.body.end_time,
    slotMinutes: req.body.slot_minutes === undefined ? undefined : Number(req.body.slot_minutes),
    maxPatients: req.body.max_patients === undefined ? undefined : Number(req.body.max_patients)
  });

  const schedule = await scheduleService.findScheduleById(scheduleId);
  return sendSuccess(res, { schedule });
});

/**
 * DELETE /api/schedules/:id (admin)
 */
const deleteSchedule = asyncHandler(async (req, res) => {
  const scheduleId = parseId(req.params.id, 'schedule');
  await scheduleService.deleteSchedule(scheduleId);
  return sendSuccess(res, { deletedId: scheduleId });
});

module.exports = {
  listDoctorSchedules,
  createSchedule,
  updateSchedule,
  deleteSchedule
};
