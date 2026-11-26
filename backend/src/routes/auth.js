'use strict';

const express = require('express');
const rateLimit = require('express-rate-limit');

const { rateLimit: rateLimitConfig } = require('../config/auth');
const { registerRules, loginRules } = require('../utils/validation');
const { validateBody } = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const { register, login, me } = require('../controllers/authController');

const router = express.Router();

/**
 * Brute-force protection for the credential endpoints.
 * 20 attempts per IP per 15 minutes by default (AUTH_RATE_LIMIT_MAX).
 */
const authLimiter = rateLimit({
  windowMs: rateLimitConfig.windowMinutes * 60 * 1000,
  limit: rateLimitConfig.maxAttempts,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler(req, res) {
    res.status(429).json({
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many attempts. Please wait a few minutes and try again.'
      }
    });
  }
});

router.post('/register', authLimiter, validateBody(registerRules), register);
router.post('/login', authLimiter, validateBody(loginRules), login);
router.get('/me', requireAuth, me);

module.exports = router;
