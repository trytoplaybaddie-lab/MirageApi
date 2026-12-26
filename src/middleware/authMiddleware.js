const Player = require('../models/Player');
const { getDBStatus } = require('../config/db');
const { sendError } = require('../utils/response');

function requireAdminKey(req, res, next) {
  const configuredKey = process.env.ADMIN_API_KEY;
  if (!configuredKey) {
    return sendError(res, 'ADMIN_API_KEY is not configured on the server.', 503);
  }

  const providedKey = req.header('x-admin-key');
  if (!providedKey || providedKey !== configuredKey) {
    return sendError(res, 'Unauthorized: invalid or missing x-admin-key header.', 401);
  }

  next();
}

function requireDB(_req, res, next) {
  if (!getDBStatus().connected) {
    return sendError(res, 'Database is not connected. Check MONGODB_URI in your environment.', 503);
  }
  next();
}

function extractSessionToken(req) {
  const authHeader = req.header('authorization');
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return (
    req.header('x-session-token') ||
    (req.body && req.body.session_token) ||
    (req.query && req.query.session_token) ||
    null
  );
}

async function requireSessionToken(req, res, next) {
  try {
    if (!getDBStatus().connected) {
      return sendError(res, 'Database is not connected. Check MONGODB_URI in your environment.', 503);
    }

    const token = extractSessionToken(req);
    if (!token) {
      return sendError(res, 'Missing session_token.', 401, { errorCode: 'AUTH_TOKEN_MISSING' });
    }

    const player = await Player.findOne({ sessionToken: token });
    if (!player) {
      return sendError(res, 'Invalid session_token.', 401, { errorCode: 'AUTH_TOKEN_INVALID' });
    }

    if (!player.sessionExpiresAt || player.sessionExpiresAt.getTime() <= Date.now()) {
      return sendError(res, 'session_token has expired.', 401, { errorCode: 'AUTH_TOKEN_EXPIRED' });
    }

    req.player = player;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { requireAdminKey, requireDB, requireSessionToken, extractSessionToken };
