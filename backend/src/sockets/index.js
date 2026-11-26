'use strict';

const { Server } = require('socket.io');

const { corsOrigins } = require('../config/database');
const { queryOne } = require('../db/connection');
const { verifyToken } = require('../utils/token');
const queueService = require('../services/queueService');
const notificationService = require('../services/notificationService');

/**
 * Socket.IO layer.
 *
 * Authentication: the client sends its JWT in the handshake (`auth.token` or the
 * Authorization header). The verified user id decides which rooms the socket may
 * join; the browser can never choose another patient's room.
 *
 * Rooms
 *   user:{userId}                 the patient's own position updates
 *   queue:{doctorId}:{date}       public (anonymised) live queue
 *   admin:queue:{doctorId}:{date} full live queue, patient names included
 *   admins                        hospital-wide OPD load updates
 */

const USER_ROOM = (userId) => `user:${userId}`;
const QUEUE_ROOM = (doctorId, date) => `queue:${doctorId}:${date}`;
const ADMIN_QUEUE_ROOM = (doctorId, date) => `admin:queue:${doctorId}:${date}`;
const ADMINS_ROOM = 'admins';

let io = null;

function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value || ''));
}

/** Removes patient identity before a snapshot reaches a public room. */
function anonymise(snapshot) {
  return {
    ...snapshot,
    entries: snapshot.entries.map(({ patient_id, patient_name, ...entry }) => entry)
  };
}

async function authenticateSocket(socket, next) {
  try {
    const headerToken = (socket.handshake.headers.authorization || '').split(' ')[1];
    const token = socket.handshake.auth && socket.handshake.auth.token
      ? socket.handshake.auth.token
      : headerToken;

    if (!token) {
      return next(new Error('AUTH_REQUIRED'));
    }

    const payload = verifyToken(token);
    const userId = Number.parseInt(payload.sub, 10);
    const user = await queryOne(
      'SELECT id, name, role FROM users WHERE id = ?',
      [userId]
    );

    if (!user) {
      return next(new Error('INVALID_TOKEN'));
    }

    socket.data.user = user;
    return next();
  } catch (error) {
    return next(new Error(error.code === 'TOKEN_EXPIRED' ? 'TOKEN_EXPIRED' : 'INVALID_TOKEN'));
  }
}

function initSockets(httpServer) {
  io = new Server(httpServer, {
    cors: { origin: corsOrigins, methods: ['GET', 'POST'], credentials: false }
  });

  io.use(authenticateSocket);

  io.on('connection', (socket) => {
    const user = socket.data.user;
    socket.join(USER_ROOM(user.id));

    if (user.role === 'admin') {
      socket.join(ADMINS_ROOM);
      queueService
        .getOpdLoad(queueService.todayString())
        .then((load) => socket.emit('load:updated', load))
        .catch((error) => console.error('[socket] load snapshot failed:', error.message));
    }

    /**
     * Subscribe to a doctor/day queue.
     * Admins may watch any queue; patients only a queue they have an entry in.
     */
    socket.on('queue:subscribe', async (payload, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      try {
        const doctorId = Number.parseInt(payload && payload.doctorId, 10);
        const date = String((payload && payload.date) || '');

        if (!Number.isInteger(doctorId) || doctorId <= 0 || !isValidDate(date)) {
          reply({ ok: false, code: 'INVALID_SUBSCRIPTION' });
          return;
        }

        if (user.role === 'admin') {
          socket.join(ADMIN_QUEUE_ROOM(doctorId, date));
        } else {
          const allowed = await queryOne(
            `SELECT q.id
               FROM queue_entries q
               JOIN appointments a ON a.id = q.appointment_id
              WHERE q.doctor_id = ? AND q.queue_date = ? AND a.patient_id = ?
              LIMIT 1`,
            [doctorId, date, user.id]
          );

          if (!allowed) {
            reply({ ok: false, code: 'FORBIDDEN' });
            socket.emit('queue:error', {
              code: 'FORBIDDEN',
              message: 'You can only follow a queue you have an appointment in.'
            });
            return;
          }

          socket.join(QUEUE_ROOM(doctorId, date));
        }

        const snapshot = await queueService.getQueueSnapshot(doctorId, date, {
          includePatientNames: user.role === 'admin'
        });

        socket.emit('queue:updated', user.role === 'admin' ? snapshot : anonymise(snapshot));
        reply({ ok: true });
      } catch (error) {
        reply({ ok: false, message: error.message });
        socket.emit('queue:error', { code: 'SUBSCRIBE_FAILED', message: error.message });
      }
    });

    socket.on('queue:unsubscribe', (payload) => {
      const doctorId = Number.parseInt(payload && payload.doctorId, 10);
      const date = String((payload && payload.date) || '');
      if (!Number.isInteger(doctorId) || !isValidDate(date)) return;
      socket.leave(QUEUE_ROOM(doctorId, date));
      socket.leave(ADMIN_QUEUE_ROOM(doctorId, date));
    });
  });

  return io;
}

/**
 * Broadcast everything that changed after a queue-affecting commit.
 * Called (and deliberately not awaited) by controllers once their transaction
 * has committed, so the database is always the source of truth.
 */
async function notifyQueueChanged(doctorId, date) {
  if (!io) return;

  try {
    const detailed = await queueService.getQueueSnapshot(doctorId, date, {
      includePatientNames: true
    });

    io.to(ADMIN_QUEUE_ROOM(doctorId, date)).emit('queue:updated', detailed);
    io.to(QUEUE_ROOM(doctorId, date)).emit('queue:updated', anonymise(detailed));

    // Each patient only ever receives their own position.
    for (const entry of detailed.entries) {
      if (!entry.patient_id) continue;
      io.to(USER_ROOM(entry.patient_id)).emit('queue:position', {
        doctorId: Number(doctorId),
        date,
        entry: {
          id: entry.id,
          token_no: entry.token_no,
          status: entry.status,
          is_emergency: entry.is_emergency,
          position: entry.position,
          patients_ahead: entry.patients_ahead,
          estimated_wait_minutes: entry.estimated_wait_minutes
        }
      });
    }

    // Approaching-turn notifications are created from the committed snapshot;
    // the unique dedupe key makes repeat broadcasts harmless.
    const notifications = await notificationService.createApproachingNotifications(detailed);
    notifications.forEach(emitUserNotification);

    await notifyOpdLoad(date);
  } catch (error) {
    console.error('[socket] queue broadcast failed:', error.message);
  }
}

/**
 * Delivers one stored notification to its owner's private room only.
 * Used for patient alerts and for the staff queue-alert inbox.
 */
function emitUserNotification(notification) {
  if (!io || !notification) return;
  const { user_id: userId, ...payload } = notification;
  io.to(USER_ROOM(userId)).emit('notification:new', payload);
}

async function notifyOpdLoad(date) {
  if (!io) return;
  try {
    const load = await queueService.getOpdLoad(date);
    io.to(ADMINS_ROOM).emit('load:updated', load);
  } catch (error) {
    console.error('[socket] load broadcast failed:', error.message);
  }
}

module.exports = {
  initSockets,
  notifyQueueChanged,
  notifyOpdLoad,
  emitUserNotification,
  QUEUE_ROOM,
  ADMIN_QUEUE_ROOM,
  USER_ROOM,
  ADMINS_ROOM
};
