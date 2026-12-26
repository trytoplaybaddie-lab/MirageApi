const Player = require('../models/Player');
const { getDBStatus } = require('../config/db');
const { sendError } = require('../utils/response');
const { repairPlayerCurrencies } = require('../services/currencyService');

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
  const body = req.body || {};
  const query = req.query || {};
  return (
    req.header('x-session-token') ||
    req.header('session_token') ||
    req.header('sessiontoken') ||
    body.session_token ||
    body.sessionToken ||
    body.SessionToken ||
    body.token ||
    body.accessToken ||
    query.session_token ||
    query.sessionToken ||
    query.token ||
    null
  );
}

function extractSteamIdHeaderOrBody(req) {
  const body = req.body || {};
  const query = req.query || {};
  const value =
    req.header('x-steam-id') ||
    req.header('x-player-id') ||
    body.steamId ||
    body.steam_id ||
    body.playerId ||
    body.player_id ||
    query.steamId ||
    query.steam_id ||
    null;
  return value ? String(value).trim() : null;
}

async function resolvePlayerByToken(req) {
  const token = extractSessionToken(req);
  if (token) {
    const player = await Player.findOne({
      $or: [{ session_token: token }, { sessionToken: token }]
    });
    if (player) {
      if (player.sessionExpiresAt && player.sessionExpiresAt.getTime() <= Date.now()) {
        return { error: 'AUTH_TOKEN_EXPIRED', message: 'session_token has expired.' };
      }
      await repairPlayerCurrencies({ _id: player._id }, player).catch(() => false);
      return { player, token };
    }
  }

  // Fallback: resolve by x-steam-id injected by HSHO:Mirage launcher
  const steamId = extractSteamIdHeaderOrBody(req);
  if (steamId) {
    const player = await Player.findOne({
      $or: [{ steamId }, { playerId: steamId }]
    });
    if (player) {
      await repairPlayerCurrencies({ _id: player._id }, player).catch(() => false);
      return { player, token: token || null, resolvedBy: 'steamId' };
    }
  }

  if (!token) return { error: 'AUTH_TOKEN_MISSING', message: 'Missing session_token.' };
  return { error: 'AUTH_TOKEN_INVALID', message: 'Invalid session_token.' };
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
  extractSteamIdHeaderOrBody,
  resolvePlayerByToken
};
