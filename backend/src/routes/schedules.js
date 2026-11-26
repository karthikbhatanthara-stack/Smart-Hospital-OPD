'use strict';

const express = require('express');

const {
  createSchedule,
  updateSchedule,
  deleteSchedule
} = require('../controllers/scheduleController');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/role');
const { validateBody } = require('../middleware/validate');
const { createScheduleRules, updateScheduleRules } = require('../utils/validation');

const router = express.Router();

// All schedule writes are administrator-only.
router.post('/', requireAuth, requireAdmin, validateBody(createScheduleRules), createSchedule);
router.put('/:id', requireAuth, requireAdmin, validateBody(updateScheduleRules), updateSchedule);
router.delete('/:id', requireAuth, requireAdmin, deleteSchedule);

module.exports = router;
