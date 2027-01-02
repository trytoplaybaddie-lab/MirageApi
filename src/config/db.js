const mongoose = require('mongoose');

let isConnected = false;
let listenersAttached = false;
let reconnectTimer = null;
let retryAttempt = 0;

function attachConnectionListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('connected', () => {
    isConnected = true;
    retryAttempt = 0;
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    console.log(`[DB] Connected to MongoDB: ${mongoose.connection.name}`);
  });

  mongoose.connection.on('reconnected', () => {
    isConnected = true;
    retryAttempt = 0;
    console.log('[DB] Reconnected to MongoDB.');
  });

  mongoose.connection.on('disconnected', () => {
    isConnected = false;
    console.warn('[DB] MongoDB disconnected.');
    scheduleReconnect();
  });

  mongoose.connection.on('error', (err) => {
    console.error('[DB] MongoDB connection error:', err.message);
  });
}

function scheduleReconnect() {
  if (reconnectTimer || !process.env.MONGODB_URI) return;
  if (mongoose.connection.readyState === 1 || mongoose.connection.readyState === 2) return;

  retryAttempt += 1;
  const delayMs = Math.min(30000, 2000 * Math.pow(2, Math.min(retryAttempt - 1, 4)));
  console.log(`[DB] Retrying MongoDB connection in ${Math.round(delayMs / 1000)}s (attempt ${retryAttempt})...`);

  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;
    await connectDB();
  }, delayMs);

  // Allow graceful shutdown even if a reconnect timer is pending
  if (typeof reconnectTimer.unref === 'function') {
    reconnectTimer.unref();
  }
}

async function connectDB() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    console.warn('[DB] MONGODB_URI is not set in .env — running without database connection.');
    return false;
  }

  attachConnectionListeners();

  if (mongoose.connection.readyState === 1) {
    isConnected = true;
    return true;
  }

  try {
    const dbName = process.env.MONGODB_DB_NAME || undefined;
    const options = {
      maxPoolSize: 10,
      minPoolSize: 1,
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
      connectTimeoutMS: 10000,
      heartbeatFrequencyMS: 15000,
      retryWrites: true
    };
    if (dbName) options.dbName = dbName;

    await mongoose.connect(uri, options);
    isConnected = true;
    retryAttempt = 0;
    return true;
  } catch (err) {
    isConnected = false;
    console.error('[DB] Failed to connect to MongoDB:', err.message);
    scheduleReconnect();
    return false;
  }
}

function getDBStatus() {
  // 0 = disconnected, 1 = connected, 2 = connecting, 3 = disconnecting
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  return {
    connected: isConnected && mongoose.connection.readyState === 1,
    state: states[mongoose.connection.readyState] || 'unknown',
    database: mongoose.connection.name || null
  };
}

function clearReconnectTimer() {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

module.exports = { connectDB, getDBStatus, clearReconnectTimer };
