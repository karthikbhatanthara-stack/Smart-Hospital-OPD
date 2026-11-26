'use strict';

/**
 * Error helper carrying the HTTP status and machine-readable code that the
 * central error middleware turns into a consistent JSON response.
 */
class HttpError extends Error {
  constructor(statusCode, code, message, details) {
    super(message);
    this.name = 'HttpError';
    this.statusCode = statusCode;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

function httpError(statusCode, code, message, details) {
  return new HttpError(statusCode, code, message, details);
}

module.exports = { HttpError, httpError };
