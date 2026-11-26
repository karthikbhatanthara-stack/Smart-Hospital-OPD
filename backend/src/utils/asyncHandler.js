'use strict';

/**
 * Wraps async route handlers so rejected promises reach the central error
 * middleware instead of crashing the process (Express 4 does not do this).
 */
function asyncHandler(handler) {
  return function wrapped(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

module.exports = asyncHandler;
