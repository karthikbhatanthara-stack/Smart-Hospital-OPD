'use strict';

const express = require('express');

const { getOverview } = require('../controllers/analyticsController');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/role');

const router = express.Router();

// OPD statistics are staff-only.
router.get('/overview', requireAuth, requireAdmin, getOverview);

module.exports = router;
