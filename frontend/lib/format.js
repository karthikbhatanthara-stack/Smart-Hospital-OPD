/**
 * Date and time helpers.
 * MySQL DATETIME values arrive as strings ("2026-11-24 09:30:00"), so they are
 * parsed with a space → "T" replacement to keep the server's wall-clock time
 * instead of shifting it through UTC.
 */

function toDate(value) {
  if (!value) return null;

  const text = String(value);

  // A bare "YYYY-MM-DD" would be parsed as UTC midnight and displayed as the
  // previous day west of Greenwich. Build it as a local date instead.
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const local = new Date(year, month - 1, day);
    if (
      local.getFullYear() !== year ||
      local.getMonth() !== month - 1 ||
      local.getDate() !== day
    ) {
      return null;
    }
    return local;
  }

  const date = new Date(text.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? null : date;
}

export function todayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function addDaysIso(days, from = todayIso()) {
  const date = toDate(`${from}T00:00:00`);
  if (!date) return from;
  date.setDate(date.getDate() + Number(days));
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

export function formatDate(value) {
  const date = toDate(value);
  if (!date) return '—';
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  });
}

export function formatTime(value) {
  const date = toDate(value);
  if (!date) return '—';
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function formatDateTime(value) {
  const date = toDate(value);
  if (!date) return '—';
  return `${formatDate(value)}, ${formatTime(value)}`;
}

/** "09:00:00" → "9:00 AM" without inventing a date. */
export function formatClockTime(value) {
  const [hours, minutes] = String(value || '').split(':').map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return '—';
  const date = new Date();
  date.setHours(hours, minutes, 0, 0);
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function tokenLabel(tokenNo) {
  return tokenNo === null || tokenNo === undefined ? '—' : `Token ${tokenNo}`;
}
