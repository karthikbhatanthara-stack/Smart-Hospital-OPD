'use strict';

const { httpError } = require('./httpError');

/**
 * Strict positive-integer parser for route params and query strings.
 *
 * `Number.parseInt` is deliberately not used: it accepts "12abc" and
 * "1 OR 1=1" as 12 and 1. IDs must be digits only, otherwise the request is
 * rejected with 400 before any database access.
 *
 * @param {unknown} value raw request value
 * @param {string} label what the id refers to, for the error message
 * @returns {number}
 */
function parsePositiveInt(value, label = 'resource') {
  const text = String(value === undefined || value === null ? '' : value).trim();

  if (!/^\d+$/.test(text)) {
    throw httpError(400, 'INVALID_ID', `Invalid ${label} id.`);
  }

  const id = Number(text);
  if (!Number.isSafeInteger(id) || id <= 0) {
    throw httpError(400, 'INVALID_ID', `Invalid ${label} id.`);
  }

  return id;
}

module.exports = { parsePositiveInt };
