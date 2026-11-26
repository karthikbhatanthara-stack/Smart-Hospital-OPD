'use strict';

const { query, queryOne } = require('../db/connection');
const { httpError } = require('../utils/httpError');

/**
 * Analytics service — read-only aggregate queries over the same tables the
 * queue uses. Nothing here is stored separately, so the dashboard can never
 * disagree with the live queue.
 *
 * All figures are for one queue date:
 *  - appointments/bookings: every queue entry for that day (any status),
 *  - waiting / in consultation: the active queue,
 *  - capacity: the sum of `max_patients` of that day's sessions,
 *  - trend: the seven days ending on the selected date.
 */

const TREND_DAYS = 7;

function pad(value) {
  return String(value).padStart(2, '0');
}

function formatDate(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function todayString() {
  return formatDate(new Date());
}

/** Validates YYYY-MM-DD, rejecting impossible dates such as 2026-02-30. */
function normaliseDate(value) {
  if (value === undefined || value === null || value === '') return todayString();

  const text = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw httpError(422, 'VALIDATION_ERROR', 'Use a date in YYYY-MM-DD format.', {
      date: 'Use a date in YYYY-MM-DD format.'
    });
  }

  const [year, month, day] = text.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    throw httpError(422, 'VALIDATION_ERROR', 'That date does not exist.', {
      date: 'That date does not exist.'
    });
  }

  return text;
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00`);
  date.setDate(date.getDate() + days);
  return formatDate(date);
}

function toCount(value) {
  return Number(value || 0);
}

function toAverage(value) {
  if (value === null || value === undefined) return null;
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : null;
}

function percentage(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/**
 * GET /api/analytics/overview?date=YYYY-MM-DD
 */
async function getOverview(rawDate) {
  const date = normaliseDate(rawDate);

  const totals = await queryOne(
    `SELECT
        COUNT(*) AS total,
        COALESCE(SUM(status = 'waiting'), 0) AS waiting,
        COALESCE(SUM(status = 'in_consultation'), 0) AS in_consultation,
        COALESCE(SUM(status = 'completed'), 0) AS completed,
        COALESCE(SUM(status = 'no_show'), 0) AS no_show,
        COALESCE(SUM(status = 'cancelled'), 0) AS cancelled,
        COALESCE(SUM(is_emergency = 1 AND status IN ('waiting', 'in_consultation')), 0) AS emergency,
        ROUND(AVG(CASE WHEN called_at IS NOT NULL
                       THEN TIMESTAMPDIFF(MINUTE, joined_at, called_at) END)) AS avg_wait_minutes,
        ROUND(AVG(CASE WHEN completed_at IS NOT NULL AND called_at IS NOT NULL
                       THEN TIMESTAMPDIFF(MINUTE, called_at, completed_at) END)) AS avg_consult_minutes
      FROM queue_entries
      WHERE queue_date = ?`,
    [date]
  );

  const capacityRow = await queryOne(
    'SELECT COALESCE(SUM(max_patients), 0) AS capacity FROM schedules WHERE date = ?',
    [date]
  );

  const doctorCount = await queryOne(
    'SELECT COUNT(*) AS active_doctors FROM doctors WHERE is_active = 1'
  );

  const doctorRows = await query(
    `SELECT id, name, department, is_active
       FROM doctors
      ORDER BY is_active DESC, name ASC`
  );

  const statRows = await query(
    `SELECT
        doctor_id,
        COUNT(*) AS total,
        COALESCE(SUM(status = 'waiting'), 0) AS waiting,
        COALESCE(SUM(status = 'in_consultation'), 0) AS in_consultation,
        COALESCE(SUM(status = 'completed'), 0) AS completed,
        COALESCE(SUM(status = 'no_show'), 0) AS no_show,
        COALESCE(SUM(status = 'cancelled'), 0) AS cancelled,
        COALESCE(SUM(is_emergency = 1 AND status IN ('waiting', 'in_consultation')), 0) AS emergency,
        ROUND(AVG(CASE WHEN called_at IS NOT NULL
                       THEN TIMESTAMPDIFF(MINUTE, joined_at, called_at) END)) AS avg_wait_minutes
      FROM queue_entries
      WHERE queue_date = ?
      GROUP BY doctor_id`,
    [date]
  );

  const capacityRows = await query(
    `SELECT doctor_id, COALESCE(SUM(max_patients), 0) AS capacity
       FROM schedules
      WHERE date = ?
      GROUP BY doctor_id`,
    [date]
  );

  const statsByDoctor = new Map(statRows.map((row) => [Number(row.doctor_id), row]));
  const capacityByDoctor = new Map(
    capacityRows.map((row) => [Number(row.doctor_id), toCount(row.capacity)])
  );

  const doctors = doctorRows
    .filter((doctor) => doctor.is_active || statsByDoctor.has(Number(doctor.id)))
    .map((doctor) => {
      const stat = statsByDoctor.get(Number(doctor.id)) || {};
      const waiting = toCount(stat.waiting);
      const inConsultation = toCount(stat.in_consultation);
      const total = toCount(stat.total);
      const capacity = capacityByDoctor.get(Number(doctor.id)) || 0;

      return {
        id: Number(doctor.id),
        name: doctor.name,
        department: doctor.department,
        is_active: Boolean(doctor.is_active),
        total,
        waiting,
        in_consultation: inConsultation,
        completed: toCount(stat.completed),
        no_show: toCount(stat.no_show),
        cancelled: toCount(stat.cancelled),
        emergency: toCount(stat.emergency),
        active: waiting + inConsultation,
        capacity,
        utilisation: percentage(total, capacity),
        avg_wait_minutes: toAverage(stat.avg_wait_minutes)
      };
    });

  const trendStart = addDays(date, -(TREND_DAYS - 1));
  const trendRows = await query(
    `SELECT
        queue_date AS date,
        COUNT(*) AS total,
        COALESCE(SUM(status = 'completed'), 0) AS completed
      FROM queue_entries
      WHERE queue_date BETWEEN ? AND ?
      GROUP BY queue_date`,
    [trendStart, date]
  );

  const trendByDate = new Map(
    trendRows.map((row) => [
      formatDate(new Date(`${String(row.date).slice(0, 10)}T00:00:00`)),
      row
    ])
  );

  const trend = [];
  for (let offset = 0; offset < TREND_DAYS; offset += 1) {
    const day = addDays(trendStart, offset);
    const row = trendByDate.get(day);
    trend.push({
      date: day,
      total: toCount(row && row.total),
      completed: toCount(row && row.completed)
    });
  }

  const total = toCount(totals.total);
  const waiting = toCount(totals.waiting);
  const inConsultation = toCount(totals.in_consultation);
  const completed = toCount(totals.completed);
  const noShow = toCount(totals.no_show);
  const capacity = toCount(capacityRow.capacity);
  const emergency = toCount(totals.emergency);

  return {
    summary: {
      date,
      capacity,
      active_doctors: toCount(doctorCount.active_doctors),
      total,
      waiting,
      in_consultation: inConsultation,
      completed,
      no_show: noShow,
      cancelled: toCount(totals.cancelled),
      emergency,
      active: waiting + inConsultation,
      completion_rate: percentage(completed, total),
      no_show_rate: percentage(noShow, total),
      utilisation: percentage(total, capacity),
      avg_wait_minutes: toAverage(totals.avg_wait_minutes),
      avg_consult_minutes: toAverage(totals.avg_consult_minutes)
    },
    doctors,
    trend,
    trend_days: TREND_DAYS
  };
}

module.exports = { getOverview, normaliseDate, todayString };
