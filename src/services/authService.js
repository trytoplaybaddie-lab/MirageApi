const crypto = require('crypto');
const Player = require('../models/Player');
const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');
const { isFreeAllEnabled, loadCatalog, getDefaultPlayerInventory } = require('./inventoryService');
const { buildBalanceObject, repairPlayerCurrencies } = require('./currencyService');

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
  const headerSteamId =
    headers['x-steam-id'] ||
    headers['x-player-id'] ||
    headers['steamid'];
  if (headerSteamId && String(headerSteamId).trim()) {
    return String(headerSteamId).trim();
  }

  const candidateKeys = [
    'steamId', 'steam_id', 'steamID', 'platformId', 'platform_id',
    'playerId', 'player_id', 'userId', 'user_id', 'accountId', 'account_id', 'uid', 'id'
  ];

  const direct = findKeyCaseInsensitive(payload, candidateKeys);
  if (direct) return direct;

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

  try {
    const raw = JSON.stringify(payload || {});
    const match = raw.match(/\b(7656119\d{10})\b/);
    if (match) return match[1];
  } catch {
    // ignore
  }

  const username = findKeyCaseInsensitive(payload, ['username', 'displayName', 'name']);
  if (username) {
    return `dev_steam_${Buffer.from(username).toString('hex').slice(0, 12)}`;
  }

  return null;
}

const DEFAULT_IMMORTAL_DATA = [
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

/**
 * Login / Auth service — kept lightweight (<15 KB) so login is fast and never stalls the UI.
 * Never overwrites saved characterSlot / profile / stickerSlot / currencies on existing players.
 */
async function loginStarter(payload = {}, headers = {}) {
  const keys = payload && typeof payload === 'object' ? Object.keys(payload) : [];
  console.log('[Auth] Incoming login body keys:', keys.length > 0 ? keys.join(', ') : '(empty)');

  const cleanSteamId = extractSteamId(payload, headers);
  if (!cleanSteamId) {
    throw Object.assign(new Error('steamId or username is required.'), { statusCode: 400, receivedKeys: keys });
  }

  const rawName = findKeyCaseInsensitive(payload, ['username', 'displayName', 'name', 'steamName']);
  const cleanUsername = rawName || cleanSteamId;
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const sessionExpiresAt = new Date(now.getTime() + getSessionTTLMs());
  const freeAll = isFreeAllEnabled();

  const catalog = loadCatalog();
  const characterIds = catalog.filter((i) => i.category === 'character').map((i) => i.itemId);

  let serverInfo = {
    correctversion: true,
    serverVersion: '1.0.6.0',
    ServerDevVersion: '0.0.0.1',
    IsOnline: true,
    IsDevOnline: false
  };

  let playerData = {
    playerId: cleanSteamId,
    steamId: cleanSteamId,
    username: cleanUsername,
    displayName: cleanUsername,
    coin: 5000,
    amethyst: 5000,
    amulet: 5000,
    level: 100,
    exp: 999999,
    role: 'survivor',
    profile: { name: cleanUsername, avatar: '', frame: '', title: '' },
    characterSlot: {},
    stickerSlot: { survivor: [], hunter: [] },
    banStatus: { isBanned: false, reason: '', until: null, penaltyLevel: 0 },
    playerRecord: { survivor: {}, hunter: {} },
    immortalData: DEFAULT_IMMORTAL_DATA,
    isOnline: true,
    lastOnline: now
  };

  if (getDBStatus().connected) {
    const [doc, player] = await Promise.all([
      ServerInfo.findOne().lean().catch(() => null),
      Player.findOneAndUpdate(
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
            level: 100,
            exp: 999999,
            characterSlot: {},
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
            inventory: {},
            immortalData: DEFAULT_IMMORTAL_DATA,
            auth: [{ provider: 'steam', steamId: cleanSteamId, linkedAt: now }]
          }
        },
        { new: true, upsert: true }
      ).lean()
    ]);

    if (doc) {
      serverInfo = {
        correctversion: doc.correctversion ?? true,
        serverVersion: doc.serverVersion || doc.version || '1.0.6.0',
        ServerDevVersion: doc.ServerDevVersion || '0.0.0.1',
        IsOnline: doc.IsOnline ?? true,
        IsDevOnline: doc.IsDevOnline ?? false
      };
    }
    if (player) {
      await repairPlayerCurrencies({ _id: player._id }, player).catch(() => false);
      playerData = player;
    }
  }

  const balance = buildBalanceObject(playerData);
  const { coin: coinVal, gem: gemVal, token: tokenVal } = balance;
  const levelVal = playerData.level ?? 100;
  const expVal = playerData.exp ?? 999999;
  const playerIdVal = playerData.playerId || cleanSteamId;
  const displayNameVal = playerData.displayName || cleanUsername;
  const savedSlots =
    playerData.characterSlot && typeof playerData.characterSlot === 'object' && Object.keys(playerData.characterSlot).length > 0
      ? playerData.characterSlot
      : {
          hunterSlot: [],
          survivorSlot: [],
          characterhunteritem: 'Hunter_Belle',
          characteritem: 'Survivor_Tim'
        };
  const savedProfile =
    playerData.profile && typeof playerData.profile === 'object'
      ? {
          name: playerData.profile.name || displayNameVal,
          displayName: playerData.profile.displayName || playerData.profile.name || displayNameVal,
          avatar: playerData.profile.avatar || '',
          frame: playerData.profile.frame || '',
          title: playerData.profile.title || ''
        }
      : {
          name: displayNameVal,
          displayName: displayNameVal,
          avatar: '',
          frame: '',
          title: ''
        };

  // Exact shape expected by YGG GetData Player -> data.player.*
  // Discovered from YGGGameServiceFunctionLibrary.json in Mirage storage!
  const yggPlayerObject = {
    _id: playerData._id ? String(playerData._id) : playerIdVal,
    id: playerIdVal,
    playerId: playerIdVal,
    PlayerId: playerIdVal,
    GSID: playerIdVal,
    steamId: cleanSteamId,
    CSteamID: cleanSteamId,
    session_token: sessionToken,
    PlayerSessionID: sessionToken,
    username: playerData.username || cleanUsername,
    displayName: displayNameVal,
    Name: displayNameVal,
    coin: coinVal,
    amethyst: gemVal,
    amulet: tokenVal,
    gem: gemVal,
    token: tokenVal,
    Coin: coinVal,
    Gem: gemVal,
    Token: tokenVal,
    level: levelVal,
    exp: expVal,
    Level: levelVal,
    Exp: expVal,
    ...balance,
    role: playerData.role || 'survivor',
    profile: savedProfile,
    characterSlot: savedSlots,
    stickerSlot: playerData.stickerSlot || { survivor: [], hunter: [] },
    banStatus: playerData.banStatus || { isBanned: false, reason: '', until: null, penaltyLevel: 0 },
    playerRecord: playerData.playerRecord || { survivor: {}, hunter: {} },
    immortalData: playerData.immortalData || DEFAULT_IMMORTAL_DATA,
    inventory: {
      ...getDefaultPlayerInventory(),
      ...(playerData.inventory || {})
    },
    isOnline: true,
    lastOnline: now.toISOString()
  };

  return {
    status: 1,
    success: true,
    error: null,
    message: 'Login successful.',
    session_token: sessionToken,
    authToken: sessionToken,
    PlayerSessionID: sessionToken,
    userId: playerIdVal,
    expiresAt: sessionExpiresAt.toISOString(),
    steamId: cleanSteamId,
    CSteamID: cleanSteamId,
    PlayerId: playerIdVal,
    GSID: playerIdVal,
    Name: displayNameVal,
    displayName: displayNameVal,
    ...balance,
    Player: {
      GSID: playerIdVal,
      displayName: displayNameVal
    },
    PlayerBalance: {
      Coin: coinVal,
      Gem: gemVal,
      Token: tokenVal
    },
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
    CharacterList: characterIds,
    IsOnline: serverInfo.IsOnline,
    isOnline: serverInfo.IsOnline,
    IsDevOnline: serverInfo.IsDevOnline,
    correctversion: serverInfo.correctversion,
    serverVersion: serverInfo.serverVersion,
    ServerDevVersion: serverInfo.ServerDevVersion,
    serverInfo,
    serverinfo: serverInfo,
    unlockAllItems: freeAll,
    player: yggPlayerObject,
    data: {
      player: yggPlayerObject,
      session_token: sessionToken,
      authToken: sessionToken,
      PlayerSessionID: sessionToken,
      userId: playerIdVal,
      steamId: cleanSteamId,
      CSteamID: cleanSteamId,
      PlayerId: playerIdVal,
      GSID: playerIdVal,
      Name: displayNameVal,
      displayName: displayNameVal,
      ...balance,
      Player: {
        GSID: playerIdVal,
        displayName: displayNameVal
      },
      PlayerBalance: {
        Coin: coinVal,
        Gem: gemVal,
        Token: tokenVal
      },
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
      role: playerData.role || 'survivor',
      profile: savedProfile,
      characterSlot: savedSlots,
      stickerSlot: playerData.stickerSlot || { survivor: [], hunter: [] },
      playerRecord: playerData.playerRecord || { survivor: {}, hunter: {} },
      banStatus: playerData.banStatus || { isBanned: false, reason: '', until: null, penaltyLevel: 0 },
      immortalData: playerData.immortalData || DEFAULT_IMMORTAL_DATA,
      CharacterList: characterIds,
      serverInfo,
      IsOnline: serverInfo.IsOnline,
      correctversion: serverInfo.correctversion,
      serverVersion: serverInfo.serverVersion,
      ServerDevVersion: serverInfo.ServerDevVersion,
      IsDevOnline: serverInfo.IsDevOnline
    }
  };
}

module.exports = { loginStarter, extractSteamId };
