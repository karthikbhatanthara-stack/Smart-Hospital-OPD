'use strict';

const express = require('express');

const authRoutes = require('./auth');
const doctorRoutes = require('./doctors');
const scheduleRoutes = require('./schedules');
const appointmentRoutes = require('./appointments');
const queueRoutes = require('./queue');
const notificationRoutes = require('./notifications');
const analyticsRoutes = require('./analytics');

const router = express.Router();

// Every feature router is mounted under /api.
router.use('/auth', authRoutes);
router.use('/doctors', doctorRoutes);
router.use('/schedules', scheduleRoutes);
router.use('/appointments', appointmentRoutes);
router.use('/queue', queueRoutes);
router.use('/notifications', notificationRoutes);
router.use('/analytics', analyticsRoutes);

module.exports = router;
