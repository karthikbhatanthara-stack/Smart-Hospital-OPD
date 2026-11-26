'use strict';

const express = require('express');

const {
  createAppointment,
  listMyAppointments,
  cancelAppointment
} = require('../controllers/appointmentController');
const { requireAuth } = require('../middleware/auth');
const { requirePatient } = require('../middleware/role');
const { validateBody } = require('../middleware/validate');
const { createAppointmentRules } = require('../utils/validation');

const router = express.Router();

// Booking and history belong to patients; admins manage queues in Phase 4.
router.post('/', requireAuth, requirePatient, validateBody(createAppointmentRules), createAppointment);
router.get('/mine', requireAuth, requirePatient, listMyAppointments);
router.patch('/:id/cancel', requireAuth, requirePatient, cancelAppointment);

module.exports = router;
