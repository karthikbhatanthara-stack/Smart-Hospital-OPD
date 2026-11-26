'use strict';

const asyncHandler = require('../utils/asyncHandler');
const { sendSuccess } = require('../middleware/error');
const analyticsService = require('../services/analyticsService');

/**
 * GET /api/analytics/overview?date=YYYY-MM-DD
 * Hospital-wide OPD statistics, per-doctor breakdown and a 7-day trend.
 */
const getOverview = asyncHandler(async (req, res) => {
  const data = await analyticsService.getOverview(req.query.date);
  return sendSuccess(res, data);
});

module.exports = { getOverview };
