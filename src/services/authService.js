const crypto = require('crypto');
const Player = require('../models/Player');
const { getDBStatus } = require('../config/db');
const { isFreeAllEnabled, getAllItemsGrouped } = require('./inventoryService');

function getSessionTTLMs() {
  const hours = Number.parseFloat(process.env.SESSION_TTL_HOURS || '24');
  const safeHours = Number.isNaN(hours) || hours <= 0 ? 24 : hours;
  return safeHours * 60 * 60 * 1000;
}

function extractSteamId(payload = {}) {
  const direct =
    payload.steamId ||
    payload.steam_id ||
    payload.playerId ||
    payload.player_id ||
    payload.id;
  if (direct) return String(direct).trim();

  if (Array.isArray(payload.Player) && payload.Player.length > 0) {
    const p = payload.Player[0];
    const nested = p.steamId || p.steam_id || p.playerId || p.player_id;
    if (nested) return String(nested).trim();
  }

  if (payload.username) {
    return `dev_steam_${Buffer.from(String(payload.username)).toString('hex').slice(0, 12)}`;
  }

  return null;
}

/**
 * Login / Auth service:
 * Issues a session_token tied to steamId and saves the full player document
 * into MongoDB (`players` collection) per HSHO CON.
 */
async function loginStarter(payload = {}) {
  const cleanSteamId = extractSteamId(payload);
  if (!cleanSteamId) {
    throw Object.assign(new Error('steamId or username is required.'), { statusCode: 400 });
  }

  const cleanUsername = String(payload.username || cleanSteamId).trim();
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const sessionExpiresAt = new Date(now.getTime() + getSessionTTLMs());
  const freeAll = isFreeAllEnabled();
  const allItems = getAllItemsGrouped();

  let playerData = {
    playerId: cleanSteamId,
    steamId: cleanSteamId,
    username: cleanUsername,
    displayName: cleanUsername,
    coin: 5000,
    amethyst: 5000,
    amulet: 5000,
    role: 'survivor',
    profile: { name: cleanUsername, avatar: '', frame: '', title: '' },
    characterSlot: { survivor: [], hunter: [], activeSurvivor: null, activeHunter: null },
    stickerSlot: { survivor: [], hunter: [] },
    banStatus: { isBanned: false, reason: '', until: null, penaltyLevel: 0 },
    playerRecord: { survivor: {}, hunter: {} },
    inventory: {},
    immortalData: [],
    isOnline: true,
    lastOnline: now
  };

  if (getDBStatus().connected) {
    const player = await Player.findOneAndUpdate(
      { steamId: cleanSteamId },
      {
        $set: {
          steamId: cleanSteamId,
          session_token: sessionToken,
          sessionExpiresAt,
          username: cleanUsername,
          isOnline: true,
          lastOnline: now
        },
        $setOnInsert: {
          playerId: cleanSteamId,
          displayName: cleanUsername,
          profile: { name: cleanUsername, avatar: '', frame: '', title: '' },
          coin: 5000,
          amethyst: 5000,
          amulet: 5000,
          characterSlot: { survivor: [], hunter: [], activeSurvivor: null, activeHunter: null },
          role: 'survivor',
          banStatus: { isBanned: false, reason: '', until: null, penaltyLevel: 0, warnings: 0, history: [], updatedAt: null, updatedBy: '' },
          playerRecord: { survivor: {}, hunter: {} },
          stickerSlot: { survivor: [], hunter: [] },
          inventory: {},
          immortalData: [],
          auth: [{ provider: 'steam', steamId: cleanSteamId, linkedAt: now }]
        }
      },
      { new: true, upsert: true }
    ).lean();

    playerData = player;
  }

  return {
    status: 1,
    success: true,
    message: 'Login successful.',
    session_token: sessionToken,
    expiresAt: sessionExpiresAt.toISOString(),
    steamId: cleanSteamId,
    user: {
      playerId: playerData.playerId || cleanSteamId,
      steamId: playerData.steamId,
      username: playerData.username || cleanUsername,
      displayName: playerData.displayName || cleanUsername,
      coin: playerData.coin ?? 5000,
      amethyst: playerData.amethyst ?? 5000,
      amulet: playerData.amulet ?? 5000,
      role: playerData.role || 'survivor',
      profile: playerData.profile || {},
      characterSlot: playerData.characterSlot || {},
      stickerSlot: playerData.stickerSlot || {},
      banStatus: playerData.banStatus || {},
      playerRecord: playerData.playerRecord || {},
      immortalData: playerData.immortalData || [],
      isOnline: true,
      unlockAllItems: freeAll
    },
    inventorySummary: {
      unlockAll: freeAll,
      count: allItems.totalCount,
      price: 0
    },
    data: {
      session_token: sessionToken,
      steamId: cleanSteamId,
      playerId: playerData.playerId || cleanSteamId,
      profile: playerData.profile || {},
      coin: playerData.coin ?? 5000,
      amethyst: playerData.amethyst ?? 5000,
      amulet: playerData.amulet ?? 5000,
      characterSlot: playerData.characterSlot || {},
      stickerSlot: playerData.stickerSlot || {},
      role: playerData.role || 'survivor',
      banStatus: playerData.banStatus || {},
      playerRecord: playerData.playerRecord || {},
      immortalData: playerData.immortalData || []
    }
  };
}

module.exports = { loginStarter, extractSteamId };
