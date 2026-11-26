'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../middleware/error');
const notificationService = require('../services/notificationService');
const { parsePositiveInt } = require('../utils/parsePositiveInt');

/**
 * GET /api/notifications
 * The signed-in user's own notifications, newest first, with the unread count.
 */
const listNotifications = asyncHandler(async (req, res) => {
  const data = await notificationService.listNotifications(req.user.id);
  return sendSuccess(res, data);
});

/**
 * PATCH /api/notifications/:id/read
 * Idempotent: marking an already-read notification succeeds.
 */
const markRead = asyncHandler(async (req, res) => {
  const notificationId = parsePositiveInt(req.params.id, 'notification');

  const notification = await notificationService.markNotificationRead(req.user.id, notificationId);
  return sendSuccess(res, { notification });
});

module.exports = { listNotifications, markRead };
