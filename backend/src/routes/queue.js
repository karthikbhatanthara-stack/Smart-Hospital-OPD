'use strict';

const express = require('express');

const {
  getQueue,
  getMyQueueStatus,
  callNextPatient,
  markEmergency,
  updateQueueStatus
} = require('../controllers/queueController');
const { requireAuth } = require('../middleware/auth');
const { requireAdmin, requirePatient } = require('../middleware/role');
const { validateBody } = require('../middleware/validate');
const { callNextRules, queueStatusRules } = require('../utils/validation');

const router = express.Router();

// Any signed-in user can read a queue; patient names are only included for admins.
router.get('/', requireAuth, getQueue);
router.get('/my-status', requireAuth, requirePatient, getMyQueueStatus);

router.post('/call-next', requireAuth, requireAdmin, validateBody(callNextRules), callNextPatient);
router.patch('/:id/emergency', requireAuth, requireAdmin, markEmergency);
router.patch(
  '/:id/status',
  requireAuth,
  requireAdmin,
  validateBody(queueStatusRules),
  updateQueueStatus
);

module.exports = router;
