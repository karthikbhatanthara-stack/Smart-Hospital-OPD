'use strict';

/**
 * Consistent API response helpers.
 * Every endpoint answers with either
 *   { success: true, data: ... }
 * or
 *   { success: false, error: { code, message, details? } }
 */
function sendSuccess(res, data, statusCode = 200) {
  return res.status(statusCode).json({ success: true, data });
}

function sendError(res, statusCode, code, message, details) {
  const error = { code, message };
  if (details !== undefined) {
    error.details = details;
  }
  return res.status(statusCode).json({ success: false, error });
}

/**
 * Unknown route handler.
 */
function notFound(req, res) {
  sendError(res, 404, 'NOT_FOUND', `No route matches ${req.method} ${req.originalUrl}`);
}

/**
 * Centralised error handler: hides stack traces in production and turns
 * unexpected database errors into a generic 500 response.
 */
function errorHandler(error, req, res, next) { // eslint-disable-line no-unused-vars
  // Malformed JSON bodies are a client error, not a server failure.
  if (error.type === 'entity.parse.failed') {
    return sendError(res, 400, 'INVALID_JSON', 'The request body is not valid JSON.');
  }

  const statusCode = error.statusCode || 500;

  if (statusCode >= 500) {
    console.error(`[${req.method} ${req.originalUrl}]`, error);
  }

  if (res.headersSent) {
    return next(error);
  }

  const code = error.code && typeof error.code === 'string' ? error.code : 'INTERNAL_ERROR';
  const message =
    statusCode >= 500 && process.env.NODE_ENV === 'production'
      ? 'Something went wrong. Please try again.'
      : error.message || 'Unexpected error';

  // `details` carries field-level validation messages to the client.
  return sendError(res, statusCode, code, message, error.details);
}

module.exports = { sendSuccess, sendError, notFound, errorHandler };
