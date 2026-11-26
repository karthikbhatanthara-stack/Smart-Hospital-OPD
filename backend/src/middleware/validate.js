'use strict';

const { httpError } = require('../utils/httpError');

/**
 * validateBody(rules) — checks req.body against a set of rule functions.
 *
 * A rule returns null when the value is acceptable, or an error message.
 * All failures are returned at once as a 422 response:
 *   { success: false, error: { code: 'VALIDATION_ERROR', details: { field: msg } } }
 *
 * The parsed output of this middleware is never trusted as a security check:
 * values are still normalised and re-checked by the database constraints.
 */
function validateBody(rules) {
  return function validateBodyMiddleware(req, res, next) {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const errors = {};

    for (const [field, rule] of Object.entries(rules)) {
      const message = rule(body[field], body);
      if (message) {
        errors[field] = message;
      }
    }

    if (Object.keys(errors).length > 0) {
      return next(
        httpError(422, 'VALIDATION_ERROR', 'Please correct the highlighted fields.', errors)
      );
    }

    return next();
  };
}

module.exports = { validateBody };
