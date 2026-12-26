const crypto = require('crypto');
const Player = require('../models/Player');
const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');
const { isFreeAllEnabled, getAllItemsGrouped } = require('./inventoryService');

function getSessionTTLMs() {
  const hours = Number.parseFloat(process.env.SESSION_TTL_HOURS || '24');
  const safeHours = Number.isNaN(hours) || hours <= 0 ? 24 : hours;
  return safeHours * 60 * 60 * 1000;
}

function findKeyCaseInsensitive(obj, targetKeys) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const entries = Object.entries(obj);
  for (const key of targetKeys) {
    const match = entries.find(([k]) => k.toLowerCase() === key.toLowerCase());
    if (match && match[1] !== undefined && match[1] !== null && String(match[1]).trim() !== '') {
      return String(match[1]).trim();
    }
  }
  return null;
}

function extractSteamId(payload = {}, headers = {}) {
  // 1. Header injected by HSHO:Mirage launcher from the running Steam app
  const headerSteamId =
    headers['x-steam-id'] ||
    headers['x-player-id'] ||
    headers['steamid'];
  if (headerSteamId && String(headerSteamId).trim()) {
    return String(headerSteamId).trim();
  }

  // 2. Direct / case-insensitive keys in JSON or form body
  const candidateKeys = [
    'steamId',
    'steam_id',
    'steamID',
    'platformId',
    'platform_id',
    'playerId',
    'player_id',
    'userId',
    'user_id',
    'accountId',
    'account_id',
    'uid',
    'id'
  ];

  const direct = findKeyCaseInsensitive(payload, candidateKeys);
  if (direct) return direct;

  // 3. Nested objects (Player[0], data, user, account)
  if (Array.isArray(payload.Player) && payload.Player.length > 0) {
    const nested = findKeyCaseInsensitive(payload.Player[0], candidateKeys);
    if (nested) return nested;
  }
  for (const wrapper of ['data', 'user', 'account', 'player']) {
    if (payload[wrapper] && typeof payload[wrapper] === 'object') {
      const nested = findKeyCaseInsensitive(payload[wrapper], candidateKeys);
      if (nested) return nested;
    }
  }

  // 4. Scan serialized body for a Steam64 ID (7656119xxxxxxxxxx)
  try {
    const raw = JSON.stringify(payload || {});
    const match = raw.match(/\b(7656119\d{10})\b/);
    if (match) return match[1];
  } catch {
    // ignore serialization errors
  }

  // 5. Fallback to username if provided
  const username = findKeyCaseInsensitive(payload, ['username', 'displayName', 'name']);
  if (username) {
    return `dev_steam_${Buffer.from(username).toString('hex').slice(0, 12)}`;
  }

  return null;
}

/**
 * Login / Auth service:
 * Issues a session_token tied to steamId and saves the full player document
 * into MongoDB (`players` collection) per HSHO CON.
 */
async function loginStarter(payload = {}, headers = {}) {
  const keys = payload && typeof payload === 'object' ? Object.keys(payload) : [];
  console.log('[Auth] Incoming login body keys:', keys.length > 0 ? keys.join(', ') : '(empty)');

  const cleanSteamId = extractSteamId(payload, headers);
  if (!cleanSteamId) {
    console.warn('[Auth] Could not extract steamId/username from body keys:', keys);
    throw Object.assign(
      new Error('steamId or username is required.'),
      { statusCode: 400, receivedKeys: keys }
    );
  }

  const rawName = findKeyCaseInsensitive(payload, ['username', 'displayName', 'name', 'steamName']);
  const cleanUsername = rawName || cleanSteamId;
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const sessionExpiresAt = new Date(now.getTime() + getSessionTTLMs());
  const freeAll = isFreeAllEnabled();
  const allItems = getAllItemsGrouped();

  // Build compact category->IDs map for MongoDB so players.inventory is never empty
  const compactInventoryIds = {};
  for (const [catKey, arr] of Object.entries(allItems.inventoryByCategory || {})) {
    compactInventoryIds[catKey] = arr.map((x) => x.itemId);
  }
  const characterIds = compactInventoryIds.characters || [];
  const defaultImmortalData = [
    'Belle_Cutter_00007',
    'Ratri_Bracelet_00004',
    'Item_Chaplet_Undying',
    'OnHit_HRK_Bag_00005',
    'OnKill_HRK_Bag_00005',
    'HRK_Bag_00005',
    'Item_Rattan_Amethyst',
    'Kamiko_Mask_00013',
    'HolyWater_PaperShoot',
    'Verona_Rapier_00001',
    'HolyRice_Komebukuro',
    'Syringe_00001'
  ];

  // Load current serverInfo from MongoDB (fallback matches Serverinfo.txt)
  let serverInfo = {
    correctversion: true,
    serverVersion: '1.0.6.0',
    ServerDevVersion: '0.0.0.1',
    IsOnline: true,
    IsDevOnline: false
  };
  if (getDBStatus().connected) {
    try {
      const doc = await ServerInfo.findOne().lean();
      if (doc) {
        serverInfo = {
          correctversion: doc.correctversion ?? true,
          serverVersion: doc.serverVersion || doc.version || '1.0.6.0',
          ServerDevVersion: doc.ServerDevVersion || '0.0.0.1',
          IsOnline: doc.IsOnline ?? true,
          IsDevOnline: doc.IsDevOnline ?? false
        };
      }
    } catch (err) {
      console.warn('[Auth] Could not load serverInfo:', err.message);
    }
  }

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
          lastOnline: now,
          ...(freeAll ? { inventory: compactInventoryIds, immortalData: defaultImmortalData } : {})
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
          banStatus: {
            isBanned: false,
            reason: '',
            until: null,
            penaltyLevel: 0,
            warnings: 0,
            history: [],
            updatedAt: null,
            updatedBy: ''
          },
          playerRecord: { survivor: {}, hunter: {} },
          stickerSlot: { survivor: [], hunter: [] },
          auth: [{ provider: 'steam', steamId: cleanSteamId, linkedAt: now }]
        }
      },
      { new: true, upsert: true }
    ).lean();

    playerData = player;
  }

  const coinVal = playerData.coin ?? 5000;
  const gemVal = playerData.amethyst ?? 5000;
  const tokenVal = playerData.amulet ?? 5000;
  const levelVal = playerData.level ?? 100;
  const expVal = playerData.exp ?? 999999;

  return {
    status: 1,
    success: true,
    error: null,
    message: 'Login successful.',
    session_token: sessionToken,
    PlayerSessionID: sessionToken,
    expiresAt: sessionExpiresAt.toISOString(),
    steamId: cleanSteamId,
    CSteamID: cleanSteamId,
    PlayerId: playerData.playerId || cleanSteamId,
    Name: playerData.displayName || cleanUsername,
    Coin: coinVal,
    Gem: gemVal,
    Token: tokenVal,
    Level: levelVal,
    Exp: expVal,
    coin: coinVal,
    gem: gemVal,
    token: tokenVal,
    amethyst: gemVal,
    amulet: tokenVal,
    level: levelVal,
    exp: expVal,
    CharacterList: characterIds,
    IsOnline: serverInfo.IsOnline,
    isOnline: serverInfo.IsOnline,
    IsDevOnline: serverInfo.IsDevOnline,
    correctversion: serverInfo.correctversion,
    serverVersion: serverInfo.serverVersion,
    ServerDevVersion: serverInfo.ServerDevVersion,
    serverInfo,
    serverinfo: serverInfo,
    user: {
      playerId: playerData.playerId || cleanSteamId,
      PlayerId: playerData.playerId || cleanSteamId,
      steamId: playerData.steamId,
      CSteamID: playerData.steamId,
      username: playerData.username || cleanUsername,
      displayName: playerData.displayName || cleanUsername,
      Name: playerData.displayName || cleanUsername,
      coin: coinVal,
      gem: gemVal,
      token: tokenVal,
      amethyst: gemVal,
      amulet: tokenVal,
      Coin: coinVal,
      Gem: gemVal,
      Token: tokenVal,
      level: levelVal,
      Level: levelVal,
      exp: expVal,
      Exp: expVal,
      CharacterList: characterIds,
      currency: {
        coin: coinVal,
        gem: gemVal,
        token: tokenVal,
        amethyst: gemVal,
        amulet: tokenVal
      },
      role: playerData.role || 'survivor',
      profile: playerData.profile || {},
      characterSlot: playerData.characterSlot || {},
      stickerSlot: playerData.stickerSlot || {},
      banStatus: playerData.banStatus || {},
      playerRecord: playerData.playerRecord || {},
      immortalData: playerData.immortalData || defaultImmortalData,
      inventory: allItems.inventoryByCategory,
      isOnline: true,
      unlockAllItems: freeAll
    },
    inventory: allItems.inventoryByCategory,
    inventorySummary: {
      unlockAll: freeAll,
      count: allItems.totalCount,
      categories: allItems.categories,
      price: 0
    },
    data: {
      session_token: sessionToken,
      PlayerSessionID: sessionToken,
      steamId: cleanSteamId,
      CSteamID: cleanSteamId,
      playerId: playerData.playerId || cleanSteamId,
      PlayerId: playerData.playerId || cleanSteamId,
      Name: playerData.displayName || cleanUsername,
      profile: playerData.profile || {},
      coin: coinVal,
      gem: gemVal,
      token: tokenVal,
      amethyst: gemVal,
      amulet: tokenVal,
      Coin: coinVal,
      Gem: gemVal,
      Token: tokenVal,
      level: levelVal,
      Level: levelVal,
      exp: expVal,
      Exp: expVal,
      CharacterList: characterIds,
      currency: {
        coin: coinVal,
        gem: gemVal,
        token: tokenVal,
        amethyst: gemVal,
        amulet: tokenVal
      },
      characterSlot: playerData.characterSlot || {},
      stickerSlot: playerData.stickerSlot || {},
      role: playerData.role || 'survivor',
      banStatus: playerData.banStatus || {},
      playerRecord: playerData.playerRecord || {},
      inventory: allItems.inventoryByCategory,
      immortalData: playerData.immortalData || defaultImmortalData,
      serverInfo,
      serverinfo: serverInfo,
      IsOnline: serverInfo.IsOnline,
      correctversion: serverInfo.correctversion,
      serverVersion: serverInfo.serverVersion,
      ServerDevVersion: serverInfo.ServerDevVersion,
      IsDevOnline: serverInfo.IsDevOnline
    }
  };
}

module.exports = { loginStarter, extractSteamId };
