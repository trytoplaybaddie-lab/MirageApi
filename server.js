require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const mongoose = require('mongoose');
const { connectDB } = require('./src/config/db');
const { healthCheck } = require('./src/Health');
const {
  requestLogger,
  notFoundHandler,
  errorHandler
} = require('./src/middleware/commonMiddleware');
const serverInfoRoutes = require('./src/routes/serverInfoRoutes');
const authRoutes = require('./src/routes/authRoutes');
const matchmakingRoutes = require('./src/routes/matchmakingRoutes');
const inventoryRoutes = require('./src/routes/inventoryRoutes');
const playerRoutes = require('./src/routes/playerRoutes');
const liveRoutes = require('./src/routes/liveRoutes');
const logApiRoutes = require('./src/routes/logApiRoutes');
const gameDataController = require('./src/controllers/gameDataController');
const { repairAllPlayerCurrencies } = require('./src/services/currencyService');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(requestLogger);

// Serve static assets from data/static (images, json configs, etc.)
app.use('/static', express.static(path.join(__dirname, 'data', 'static')));

// Health check endpoint (for Render)
app.get('/health', healthCheck);

// Root route
app.get('/', (_req, res) => {
  res.json({
    name: 'Mirage API',
    status: 'running',
    endpoints: [
      'GET /health',
      'GET /api/serverinfo',
      'GET /api/serverinfo/:serverId',
      'POST /api/serverinfo (requires x-admin-key)',
      'DELETE /api/serverinfo/:serverId (requires x-admin-key)',
      'POST /api/auth/login (issues session_token tied to steamId)',
      'GET /api/player/me (requires session_token)',
      'PUT|POST /api/player/character-slot (requires session_token)',
      'PUT|POST /api/player/profile (requires session_token)',
      'PUT|POST /api/player/stickers (requires session_token)',
      'POST /api/matchmaking/queue',
      'GET /api/matchmaking/status/:ticketId',
      'DELETE /api/matchmaking/queue/:ticketId',
      'GET /api/matchmaking/matches',
      'GET /api/matchmaking/matches/:matchId',
      'PATCH /api/matchmaking/matches/:matchId/status (requires x-admin-key)',
      'GET /api/inventory/catalog',
      'GET /api/inventory/:playerId',
      'POST /api/inventory/:playerId/unlock-all',
      'GET /api/inventory/getall',
      'GET /api/getall'
    ]
  });
});

// API Routes
app.use('/api/serverinfo', serverInfoRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/matchmaking', matchmakingRoutes);
app.use('/api/inventory', inventoryRoutes);
app.use('/api/player', playerRoutes);
app.get('/api/getall', gameDataController.getAll);

// Game client compatibility routes (forwarded by HSHO:Mirage launcher)
app.use('/live', liveRoutes);
app.use('/preview', liveRoutes);
app.use('/logapi', logApiRoutes);

// 404 and Error Handlers
app.use(notFoundHandler);
app.use(errorHandler);

let server;

async function start() {
  await connectDB();
  // Repair legacy player documents with 0 / missing Coin, Gem, Token balances
  repairAllPlayerCurrencies()
    .then((count) => {
      if (count > 0) console.log(`[Mirage API] Repaired currencies for ${count} player document(s).`);
    })
    .catch((err) => console.warn('[Mirage API] Currency repair skipped:', err.message));

  server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Mirage API] Listening on http://0.0.0.0:${PORT}`);
  });
}

async function shutdown(signal) {
  console.log(`[Mirage API] Received ${signal}, shutting down...`);
  try {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection.readyState !== 0) {
      await mongoose.connection.close();
    }
    console.log('[Mirage API] Shutdown complete');
    process.exit(0);
  } catch (err) {
    console.error('[Mirage API] Error during shutdown:', err.message);
    process.exit(1);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start();
