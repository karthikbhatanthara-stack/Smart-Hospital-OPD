'use strict';

const { query, queryOne } = require('../db/connection');
const { httpError } = require('../utils/httpError');
const queueConfig = require('../config/queueConfig');

/**
 * Notification service.
 *
 * Two guarantees matter here:
 *  1. A patient is notified once, and only once, for each approaching turn.
 *     The `notifications` table has a unique key on (user_id, dedupe_key) and
 *     inserts use INSERT IGNORE, so a retried or concurrent broadcast cannot
 *     create a duplicate row.
 *  2. Notifications are only generated from a committed queue snapshot — never
 *     from client-supplied positions.
 */

const NOTIFICATION_COLUMNS = 'id, message, type, is_read, created_at';

async function createNotification({ userId, message, type = 'info', dedupeKey = null }) {
  const result = await query(
    `INSERT IGNORE INTO notifications (user_id, message, type, is_read, dedupe_key)
     VALUES (?, ?, ?, 0, ?)`,
    [userId, message, type, dedupeKey]
  );

  // Duplicate dedupe_key → the row already exists and nothing is created.
  if (result.affectedRows === 0) return null;

  // user_id is needed by the socket layer to address the right room; the HTTP
  // responses never include it.
  const notification = await queryOne(
    `SELECT id, user_id, ${NOTIFICATION_COLUMNS} FROM notifications WHERE id = ?`,
    [result.insertId]
  );

  return notification ? { ...notification, is_read: Boolean(notification.is_read) } : null;
}

/**
 * Creates "your turn is approaching" notifications for the waiting patients in
 * an ordered queue snapshot.
 *
 * A patient qualifies when they have between 1 and N patients ahead of them
 * (N = queueConfig.notificationThreshold, default 3). Using "at most N" instead
 * of "exactly N" means a patient whose position jumps forward — for example
 * because someone ahead was cancelled — is still told exactly once.
 *
 * @returns {Promise<Array>} the notifications created by this call
 */
async function createApproachingNotifications(snapshot) {
  const threshold = queueConfig.notificationThreshold;
  const created = [];

  for (const entry of snapshot.entries) {
    if (entry.status !== 'waiting') continue;
    if (!entry.patient_id) continue;
    if (entry.patients_ahead < 1 || entry.patients_ahead > threshold) continue;

    const message =
      entry.patients_ahead === 1
        ? `You are next in line for ${snapshot.doctor.name} (token ${entry.token_no}). Please be ready.`
        : `Your turn is approaching: ${entry.patients_ahead} patients ahead for ${snapshot.doctor.name} (token ${entry.token_no}).`;

    const notification = await createNotification({
      userId: entry.patient_id,
      message,
      type: 'queue',
      // One notification per queue entry, no matter how often the queue changes.
      dedupeKey: `queue-approach:${entry.id}`
    });

    if (notification) created.push(notification);
  }

  return created;
}

/**
 * Creates the same alert for every hospital administrator.
 *
 * The unique key is (user_id, dedupe_key), so the caller supplies one stable
 * key per staff event and each admin can never receive it twice.
 *
 * @returns {Promise<Array>} the notifications created by this call
 */
async function createAdminNotifications({ message, type = 'queue', dedupeKey = null }) {
  const admins = await query("SELECT id FROM users WHERE role = 'admin'");
  const created = [];

  for (const admin of admins) {
    const notification = await createNotification({
      userId: admin.id,
      message,
      type,
      dedupeKey
    });

    if (notification) created.push(notification);
  }

  return created;
}

async function listNotifications(userId, limit = 100) {
  const rows = await query(
    `SELECT ${NOTIFICATION_COLUMNS}
       FROM notifications
      WHERE user_id = ?
      ORDER BY created_at DESC, id DESC
      LIMIT ?`,
    [userId, limit]
  );

  const unread = await queryOne(
    'SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND is_read = 0',
    [userId]
  );

  return {
    notifications: rows.map((row) => ({ ...row, is_read: Boolean(row.is_read) })),
    unreadCount: Number(unread.unread || 0)
  };
}

async function markNotificationRead(userId, notificationId) {
  const existing = await queryOne(
    'SELECT id, is_read FROM notifications WHERE id = ? AND user_id = ?',
    [notificationId, userId]
  );

  if (!existing) {
    // Someone else's notification is reported as missing, never as theirs.
    throw httpError(404, 'NOTIFICATION_NOT_FOUND', 'That notification does not exist.');
  }

  if (!existing.is_read) {
    await query('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?', [
      notificationId,
      userId
    ]);
  }

  return { id: Number(notificationId), is_read: true };
}

module.exports = {
  createNotification,
  createApproachingNotifications,
  createAdminNotifications,
  listNotifications,
  markNotificationRead
};
