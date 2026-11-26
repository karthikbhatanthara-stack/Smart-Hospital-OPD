'use strict';

const http = require('http');
const express = require('express');
const cors = require('cors');

const { corsOrigins } = require('./src/config/database');
const queueConfig = require('./src/config/queueConfig');
const { verifyDatabaseConnection } = require('./src/db/connection');
const apiRoutes = require('./src/routes');
const { initSockets } = require('./src/sockets');
const { sendSuccess, notFound, errorHandler } = require('./src/middleware/error');

const app = express();
const PORT = Number.parseInt(process.env.PORT, 10) || 4000;

// ---------------------------------------------------------------------------
// Core middleware
// ---------------------------------------------------------------------------
app.use(
  cors({
    origin(origin, callback) {
      // Allow same-origin / non-browser tools (no Origin header).
      if (!origin || corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      // A rejected cross-origin request is a client error, not a server fault.
      const corsError = new Error('This origin is not allowed to call the API.');
      corsError.statusCode = 403;
      corsError.code = 'CORS_FORBIDDEN';
      return callback(corsError);
    },
    credentials: false
  })
);
app.use(express.json({ limit: '100kb' }));

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
app.get('/api/health', async (req, res, next) => {
  try {
    const database = await verifyDatabaseConnection();
    return sendSuccess(res, {
      status: 'ok',
      service: 'smart-hospital-opd-backend',
      version: '1.0.0',
      environment: process.env.NODE_ENV || 'development',
      uptimeSeconds: Math.round(process.uptime()),
      queue: {
        notificationThreshold: queueConfig.notificationThreshold,
        averageConsultationMinutes: queueConfig.averageConsultationMinutes
      },
      database: { status: 'connected', ...database },
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    // The API stays up; the health probe reports the dependency failure.
    return res.status(503).json({
      success: false,
      error: {
        code: 'DATABASE_UNAVAILABLE',
        message: 'The API is running but MySQL is not reachable.',
        details: error.message
      }
    });
  }
});

app.get('/api', (req, res) => {
  sendSuccess(res, {
    name: 'Smart Hospital OPD & Queue Management API',
    version: '1.0.0',
    phase: 'Phase 8 — end-to-end testing and documentation',
    endpoints: [
      'GET /api/health',
      'POST /api/auth/register',
      'POST /api/auth/login',
      'GET /api/auth/me',
      'GET /api/doctors',
      'POST /api/doctors',
      'PUT /api/doctors/:id',
      'GET /api/doctors/:id/schedules',
      'POST /api/schedules',
      'PUT /api/schedules/:id',
      'DELETE /api/schedules/:id',
      'GET /api/doctors/:id/slots',
      'POST /api/appointments',
      'GET /api/appointments/mine',
      'PATCH /api/appointments/:id/cancel',
      'GET /api/queue',
      'GET /api/queue/my-status',
      'POST /api/queue/call-next',
      'PATCH /api/queue/:id/emergency',
      'PATCH /api/queue/:id/status',
      'GET /api/notifications',
      'PATCH /api/notifications/:id/read',
      'GET /api/analytics/overview'
    ]
  });
});

// Feature routers (auth for now; doctors, schedules, appointments, queue and
// notifications are mounted here by their phases).
app.use('/api', apiRoutes);

// ---------------------------------------------------------------------------
// Error handling (must be registered last)
// ---------------------------------------------------------------------------
app.use(notFound);
app.use(errorHandler);

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------
async function start() {
  try {
    const database = await verifyDatabaseConnection();
    console.log(`[db] connected to ${database.database} at ${database.host}:${database.port}`);
    console.log(`[db] server version ${database.serverVersion}`);
  } catch (error) {
    console.error('[db] connection check failed:', error.message);
    console.error('[db] the API will still start; fix backend/.env and run `npm run db:check`');
  }

  // Socket.IO shares the same HTTP server as the REST API.
  const server = http.createServer(app);
  initSockets(server);

  // 0.0.0.0 so the app is reachable from the browser preview as well as localhost.
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[api] listening on http://localhost:${PORT}/api`);
    console.log(`[socket] listening on ws://localhost:${PORT}`);
  });
}

if (require.main === module) {
  start();
}

module.exports = app;
