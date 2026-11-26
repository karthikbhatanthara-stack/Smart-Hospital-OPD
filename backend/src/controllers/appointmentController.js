'use strict';

const { httpError } = require('../utils/httpError');
const { parsePositiveInt } = require('../utils/parsePositiveInt');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../middleware/error');
const { isValidDateString } = require('../utils/validation');
const appointmentService = require('../services/appointmentService');
const { notifyQueueChanged } = require('../sockets');

function parseId(value, label) {
  return parsePositiveInt(value, label);
}

/**
 * GET /api/doctors/:id/slots?date=YYYY-MM-DD
 * Slot availability for one doctor and day (public).
 */
const listDoctorSlots = asyncHandler(async (req, res) => {
  const doctorId = parseId(req.params.id, 'doctor');
  const date = String(req.query.date || '').trim();

  if (!date) {
    throw httpError(400, 'DATE_REQUIRED', 'Choose a date to see the available slots.');
  }
  if (!isValidDateString(date)) {
    throw httpError(400, 'INVALID_DATE', 'Enter a valid date (YYYY-MM-DD).');
  }

  const availability = await appointmentService.getDoctorDayAvailability(doctorId, date);
  return sendSuccess(res, availability);
});

/**
 * POST /api/appointments (patient)
 */
const createAppointment = asyncHandler(async (req, res) => {
  const booking = await appointmentService.bookAppointment({
    patientId: req.user.id,
    scheduleId: Number.parseInt(req.body.schedule_id, 10),
    slotTime: req.body.slot_time
  });

  const appointment = await appointmentService.findAppointmentForPatient(
    booking.appointmentId,
    req.user.id
  );

  // Broadcast after the transaction committed; failures are logged, not fatal.
  notifyQueueChanged(booking.doctorId, booking.queueDate);

  return sendSuccess(res, { appointment }, 201);
});

/**
 * GET /api/appointments/mine (patient)
 */
const listMyAppointments = asyncHandler(async (req, res) => {
  const appointments = await appointmentService.listPatientAppointments(req.user.id);
  return sendSuccess(res, { appointments, count: appointments.length });
});

/**
 * PATCH /api/appointments/:id/cancel (patient, own appointment)
 */
const cancelAppointment = asyncHandler(async (req, res) => {
  const appointmentId = parseId(req.params.id, 'appointment');
  const cancelled = await appointmentService.cancelAppointment({
    appointmentId,
    patientId: req.user.id
  });

  notifyQueueChanged(cancelled.doctorId, cancelled.date);
  return sendSuccess(res, { cancelled: true, id: cancelled.id });
});

module.exports = {
  listDoctorSlots,
  createAppointment,
  listMyAppointments,
  cancelAppointment
};
