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
    req.header('session_token') ||
    (req.body && (req.body.session_token || req.body.sessionToken)) ||
    (req.query && (req.query.session_token || req.query.sessionToken)) ||
    null
  );
}

async function resolvePlayerByToken(req) {
  const token = extractSessionToken(req);
  if (!token) return { error: 'AUTH_TOKEN_MISSING', message: 'Missing session_token.' };

  const player = await Player.findOne({
    $or: [{ session_token: token }, { sessionToken: token }]
  });
  if (!player) return { error: 'AUTH_TOKEN_INVALID', message: 'Invalid session_token.' };

  if (player.sessionExpiresAt && player.sessionExpiresAt.getTime() <= Date.now()) {
    return { error: 'AUTH_TOKEN_EXPIRED', message: 'session_token has expired.' };
  }

  return { player, token };
}

async function requireSessionToken(req, res, next) {
  try {
    if (!getDBStatus().connected) {
      return sendError(res, 'Database is not connected. Check MONGODB_URI in your environment.', 503);
    }

    const result = await resolvePlayerByToken(req);
    if (!result.player) {
      return sendError(res, result.message, 401, { errorCode: result.error });
    }

    req.player = result.player;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = {
  requireAdminKey,
  requireDB,
  requireSessionToken,
  extractSessionToken,
  resolvePlayerByToken
};
