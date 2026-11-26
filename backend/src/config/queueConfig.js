'use strict';

function toNumber(value, fallback) {
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

/**
 * All queue behaviour is configurable from here (and can be overridden with
 * environment variables) so the rules are never hard-coded inside services,
 * controllers or the UI.
 */
const queueConfig = {
  // Notify a patient when they are this many positions away from being called.
  notificationThreshold: toNumber(process.env.QUEUE_NOTIFICATION_THRESHOLD, 3),

  // Used for the estimated waiting time when no better estimate is available.
  averageConsultationMinutes: toNumber(process.env.QUEUE_CONSULTATION_MINUTES, 10),

  // Queue statuses and the only statuses that count as "active" (still in line).
  statuses: {
    WAITING: 'waiting',
    IN_CONSULTATION: 'in_consultation',
    COMPLETED: 'completed',
    CANCELLED: 'cancelled',
    NO_SHOW: 'no_show'
  },

  // Only these entries occupy a place in the live queue.
  activeStatuses: ['waiting', 'in_consultation'],

  // Ordering rule, applied by queueService (the single implementation):
  //   1. the patient currently in consultation is shown first,
  //   2. emergency patients next, oldest emergency first,
  //   3. everyone else by token number.
  ordering: [
    "(status = 'in_consultation') DESC",
    'is_emergency DESC',
    'emergency_at ASC',
    'token_no ASC'
  ],

  // Business limits used when creating appointments.
  booking: {
    minSlotLeadMinutes: toNumber(process.env.QUEUE_MIN_LEAD_MINUTES, 0),
    maxDaysAhead: toNumber(process.env.QUEUE_MAX_DAYS_AHEAD, 30)
  }
};

module.exports = queueConfig;
