const mongoose = require('mongoose');

let isConnected = false;

async function connectDB() {
  const uri = process.env.MONGODB_URI;

  if (!uri) {
    console.warn('[DB] MONGODB_URI is not set in .env — running without database connection.');
    return false;
  }

  try {
    const dbName = process.env.MONGODB_DB_NAME || undefined;
    await mongoose.connect(uri, dbName ? { dbName } : undefined);
    isConnected = true;
    console.log(`[DB] Connected to MongoDB: ${mongoose.connection.name}`);
    return true;
  } catch (err) {
    isConnected = false;
    console.error('[DB] Failed to connect to MongoDB:', err.message);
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

module.exports = { connectDB, getDBStatus };
