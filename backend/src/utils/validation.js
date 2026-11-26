'use strict';

/**
 * Input validation and normalisation for the REST API.
 * Rules are plain functions returning `null` when valid or a human-readable
 * message when invalid, so the validateBody middleware can collect all errors
 * in one response. No third-party validation library is required.
 */

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[a-zA-Z]{2,}$/;
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;
const NAME_PATTERN = /^[A-Za-z][A-Za-z .'-]{1,119}$/;

function asString(value) {
  return typeof value === 'string' ? value : '';
}

// ------------------------------ normalisers -------------------------------
function normalizeEmail(value) {
  return asString(value).trim().toLowerCase();
}

function normalizeText(value) {
  return asString(value).trim().replace(/\s+/g, ' ');
}

/** Keeps an optional leading "+", removes spaces, dashes and brackets. */
function normalizePhone(value) {
  return asString(value).trim().replace(/[\s()-]/g, '');
}

// ------------------------------- validators -------------------------------
function validateName(value) {
  const name = normalizeText(value);
  if (!name) return 'Name is required.';
  if (name.length < 2 || name.length > 120) return 'Name must be between 2 and 120 characters.';
  if (!NAME_PATTERN.test(name)) return 'Name may only contain letters, spaces, dots, apostrophes and hyphens.';
  return null;
}

function validateEmail(value) {
  const email = normalizeEmail(value);
  if (!email) return 'Email is required.';
  if (email.length > 190) return 'Email must be 190 characters or fewer.';
  if (!EMAIL_PATTERN.test(email)) return 'Enter a valid email address.';
  return null;
}

function validatePhone(value) {
  const phone = normalizePhone(value);
  if (!phone) return 'Phone number is required.';
  if (!PHONE_PATTERN.test(phone)) return 'Enter a valid phone number (7–15 digits, optional leading +).';
  return null;
}

function validatePassword(value) {
  const password = asString(value);
  if (!password) return 'Password is required.';
  if (password.length < 8) return 'Password must be at least 8 characters.';
  if (password.length > 72) return 'Password must be 72 characters or fewer.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

function validateLoginPassword(value) {
  const password = asString(value);
  if (!password) return 'Password is required.';
  return null;
}

const registerRules = {
  name: validateName,
  email: validateEmail,
  phone: validatePhone,
  password: validatePassword
};

const loginRules = {
  email: validateEmail,
  password: validateLoginPassword
};

// ---------------------- doctors and schedules (Phase 2) --------------------
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

function normalizeDate(value) {
  return asString(value).trim();
}

/** "09:30" and "09:30:00" both normalise to "09:30:00". */
function normalizeTime(value) {
  const time = asString(value).trim();
  return time.length === 5 ? `${time}:00` : time;
}

function localTodayIso() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

function isValidDateString(value) {
  if (!DATE_PATTERN.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function parseInteger(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value;
  if (typeof value === 'string' && /^-?\d+$/.test(value.trim())) return Number.parseInt(value, 10);
  return Number.NaN;
}

function validateDepartment(value) {
  const department = normalizeText(value);
  if (!department) return 'Department is required.';
  if (department.length < 2 || department.length > 120) {
    return 'Department must be between 2 and 120 characters.';
  }
  return null;
}

function validateDate(value) {
  const date = normalizeDate(value);
  if (!date) return 'Date is required.';
  if (!isValidDateString(date)) return 'Enter a valid date (YYYY-MM-DD).';
  if (date < localTodayIso()) return 'Choose today or a future date.';
  return null;
}

function validateTime(value, label) {
  const time = normalizeTime(value);
  if (!time) return `${label} is required.`;
  if (!TIME_PATTERN.test(time)) return `${label} must be a valid time (HH:MM).`;
  return null;
}

function validateSlotMinutes(value) {
  const minutes = parseInteger(value);
  if (Number.isNaN(minutes)) return 'Slot length is required.';
  if (minutes < 5 || minutes > 240) return 'Slot length must be between 5 and 240 minutes.';
  return null;
}

function validateMaxPatients(value) {
  const max = parseInteger(value);
  if (Number.isNaN(max)) return 'Patient limit is required.';
  if (max < 1 || max > 500) return 'Patient limit must be between 1 and 500.';
  return null;
}

const doctorRules = {
  name: validateName,
  department: validateDepartment
};

const createScheduleRules = {
  doctor_id: (value) => {
    const id = parseInteger(value);
    return Number.isInteger(id) && id > 0 ? null : 'Select a doctor.';
  },
  date: validateDate,
  start_time: (value) => validateTime(value, 'Start time'),
  end_time: (value) => validateTime(value, 'End time'),
  slot_minutes: validateSlotMinutes,
  max_patients: validateMaxPatients
};

// Partial updates are allowed; only the supplied fields are checked.
const updateScheduleRules = {
  date: (value) => (value === undefined ? null : validateDate(value)),
  start_time: (value) => (value === undefined ? null : validateTime(value, 'Start time')),
  end_time: (value) => (value === undefined ? null : validateTime(value, 'End time')),
  slot_minutes: (value) => (value === undefined ? null : validateSlotMinutes(value)),
  max_patients: (value) => (value === undefined ? null : validateMaxPatients(value))
};

// -------------------------- appointments (Phase 3) ------------------------
const SLOT_PATTERN = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/;

function validateSlotTime(value) {
  const slot = asString(value).trim();
  if (!slot) return 'Choose a slot.';
  if (!SLOT_PATTERN.test(slot)) return 'Enter a valid slot time.';
  return null;
}

const createAppointmentRules = {
  schedule_id: (value) => {
    const id = parseInteger(value);
    return Number.isInteger(id) && id > 0 ? null : 'Choose an OPD session.';
  },
  slot_time: validateSlotTime
};

// ----------------------------- queue (Phase 4) ----------------------------
const QUEUE_MANUAL_STATUSES = ['completed', 'no_show', 'cancelled'];

const callNextRules = {
  doctor_id: (value) => {
    const id = parseInteger(value);
    return Number.isInteger(id) && id > 0 ? null : 'Select a doctor.';
  },
  date: (value) =>
    value === undefined || value === null || value === ''
      ? null
      : validateDate(value)
};

const queueStatusRules = {
  status: (value) => {
    const status = asString(value).trim();
    if (!status) return 'Choose the new status.';
    if (!QUEUE_MANUAL_STATUSES.includes(status)) {
      return `Status must be one of: ${QUEUE_MANUAL_STATUSES.join(', ')}.`;
    }
    return null;
  }
};

module.exports = {
  registerRules,
  loginRules,
  doctorRules,
  createScheduleRules,
  updateScheduleRules,
  createAppointmentRules,
  callNextRules,
  queueStatusRules,
  normalizeEmail,
  normalizeText,
  normalizePhone,
  normalizeDate,
  normalizeTime,
  localTodayIso,
  isValidDateString,
  validateName,
  validateEmail,
  validatePhone,
  validatePassword
};
