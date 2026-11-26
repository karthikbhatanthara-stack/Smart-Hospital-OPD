'use strict';

const express = require('express');

const { listDoctors, createDoctor, updateDoctor } = require('../controllers/doctorController');
const { listDoctorSchedules } = require('../controllers/scheduleController');
const { listDoctorSlots } = require('../controllers/appointmentController');
const { optionalAuth, requireAuth } = require('../middleware/auth');
const { requireAdmin } = require('../middleware/role');
const { validateBody } = require('../middleware/validate');
const { doctorRules } = require('../utils/validation');

const router = express.Router();

// Public listing (admins may include inactive doctors).
router.get('/', optionalAuth, listDoctors);

// A doctor's schedules — used by the booking screen and the admin schedule page.
router.get('/:id/schedules', listDoctorSchedules);

// Bookable slots of one day, with per-slot availability.
router.get('/:id/slots', listDoctorSlots);

router.post('/', requireAuth, requireAdmin, validateBody(doctorRules), createDoctor);
router.put('/:id', requireAuth, requireAdmin, validateBody(doctorRules), updateDoctor);

module.exports = router;
