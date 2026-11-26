'use strict';

const { httpError } = require('../utils/httpError');
const { parsePositiveInt } = require('../utils/parsePositiveInt');
const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../middleware/error');
const { isValidDateString } = require('../utils/validation');
const queueService = require('../services/queueService');
const notificationService = require('../services/notificationService');
const { notifyQueueChanged, emitUserNotification } = require('../sockets');

function parseDoctorId(value) {
  return parsePositiveInt(value, 'doctor');
}

/**
 * Queue alerts for the staff inbox.
 *
 * Every admin gets their own row (so read state is personal), the dedupe key is
 * unique per queue event, and delivery happens after the transaction has
 * committed — a failed alert can never fail the clinical action.
 */
function alertAdmins({ message, type = 'queue', dedupeKey }) {
  notificationService
    .createAdminNotifications({ message, type, dedupeKey })
    .then((created) => created.forEach(emitUserNotification))
    .catch((error) => console.error('[queue] admin alert failed:', error.message));
}

function parseDate(value) {
  const date = String(value || '').trim();
  if (!date) return queueService.todayString();
  if (!isValidDateString(date)) {
    throw httpError(400, 'INVALID_DATE', 'Enter a valid date (YYYY-MM-DD).');
  }
  return date;
}

/**
 * GET /api/queue?doctorId=&date=
 * Admins receive patient names; everyone else receives the anonymised queue
 * (token, position, status, emergency flag) — the same view as a waiting-room
 * screen.
 */
const getQueue = asyncHandler(async (req, res) => {
  const doctorId = parseDoctorId(req.query.doctorId);
  const date = parseDate(req.query.date);
  const includePatientNames = req.user.role === 'admin';

  const snapshot = await queueService.getQueueSnapshot(doctorId, date, {
    includePatientNames
  });

  return sendSuccess(res, { queue: snapshot });
});

/**
 * GET /api/queue/my-status (patient) — today's entries with live position.
 */
const getMyQueueStatus = asyncHandler(async (req, res) => {
  const status = await queueService.getPatientQueueStatus(req.user.id);
  return sendSuccess(res, status);
});

/**
 * POST /api/queue/call-next (admin)
 */
const callNextPatient = asyncHandler(async (req, res) => {
  const doctorId = parseDoctorId(req.body.doctor_id);
  const date = parseDate(req.body.date);

  const called = await queueService.callNext({ doctorId, date });
  notifyQueueChanged(doctorId, date);

  alertAdmins({
    message: `Token ${called.tokenNo} called for ${called.doctorName}`,
    dedupeKey: `admin:queue-called:${called.entryId}`
  });

  return sendSuccess(res, { called }, 200);
});

/**
 * PATCH /api/queue/:id/status (admin)
 */
/**
 * PATCH /api/queue/:id/emergency (admin)
 */
const markEmergency = asyncHandler(async (req, res) => {
  const entryId = parsePositiveInt(req.params.id, 'queue entry');

  const emergency = await queueService.markEntryEmergency(entryId);

  // Recalculated order, positions and estimates go out to every viewer.
  notifyQueueChanged(emergency.doctorId, emergency.date);

  alertAdmins({
    message: `Emergency priority: token ${emergency.tokenNo}${
      emergency.patientName ? ` (${emergency.patientName})` : ''
    } moved to the front for ${emergency.doctorName}`,
    type: 'emergency',
    dedupeKey: `admin:queue-emergency:${emergency.entryId}`
  });

  return sendSuccess(res, { emergency: { ...emergency, is_emergency: true } });
});

const updateQueueStatus = asyncHandler(async (req, res) => {
  const entryId = parsePositiveInt(req.params.id, 'queue entry');

  const updated = await queueService.updateEntryStatus({
    entryId,
    nextStatus: String(req.body.status || '')
  });

  notifyQueueChanged(updated.doctorId, updated.date);

  const statusMessages = {
    completed: 'completed',
    no_show: 'marked as not present',
    cancelled: 'cancelled'
  };

  alertAdmins({
    message: `Token ${updated.tokenNo} ${statusMessages[updated.status] || updated.status}${
      updated.doctorName ? ` for ${updated.doctorName}` : ''
    }`,
    dedupeKey: `admin:queue-status:${updated.entryId}:${updated.status}`
  });

  return sendSuccess(res, { entry: updated });
});

module.exports = {
  getQueue,
  getMyQueueStatus,
  callNextPatient,
  markEmergency,
  updateQueueStatus
};
