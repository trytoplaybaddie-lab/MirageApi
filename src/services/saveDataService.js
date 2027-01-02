const Player = require('../models/Player');
const { buildBalanceObject, normalizeCurrency } = require('./currencyService');
const { getNormalizedPlayerLevel } = require('./levelService');

const SAVE_KEYS = [
  'characterSlot',
  'profile',
  'stickerSlot',
  'playerRecord',
  'immortalData',
  'banStatus',
  'inventory',
  'saveData',
  'role'
];

function stripSessionFields(body) {
  const cleaned = { ...body };
  for (const key of ['session_token', 'sessionToken', 'SessionToken', 'authToken', 'PlayerSessionID', 'token', 'accessToken', '_id', '__v']) {
    delete cleaned[key];
  }
  return cleaned;
}

// Build the complete saved player state in the shape read by HSURGameInstance
// (PlayerInfo, LocalInventory, S_HunterSlotArray / S_SurvivorSlotArray, PlayerBalance).
function buildSaveDocument(player) {
  const balance = buildBalanceObject(player);
  return {
    status: 1,
    error: null,
    playerId: player.playerId || player.steamId,
    steamId: player.steamId,
    CSteamID: player.steamId,
    userId: player.playerId || player.steamId,
    GSID: player.playerId || player.steamId,
    displayName: player.displayName || player.username || player.steamId,
    Name: player.displayName || player.username || player.steamId,
    ...balance,
    Player: {
      GSID: player.playerId || player.steamId,
      displayName: player.displayName || player.username || player.steamId
    },
    Level: getNormalizedPlayerLevel(player).level,
    Exp: getNormalizedPlayerLevel(player).exp,
    NextLevelExp: getNormalizedPlayerLevel(player).nextLevelExp,
    level: getNormalizedPlayerLevel(player).level,
    exp: getNormalizedPlayerLevel(player).exp,
    nextLevelExp: getNormalizedPlayerLevel(player).nextLevelExp,
    role: player.role || 'survivor',
    characterSlot: player.characterSlot || {},
    slots: player.characterSlot || {},
    hunterSlot: (player.characterSlot && player.characterSlot.hunterSlot) || [],
    survivorSlot: (player.characterSlot && player.characterSlot.survivorSlot) || [],
    profile: player.profile || {},
    stickerSlot: player.stickerSlot || { survivor: [], hunter: [] },
    playerRecord: player.playerRecord || { survivor: {}, hunter: {} },
    immortalData: player.immortalData || [],
    banStatus: player.banStatus || { isBanned: false, reason: '', until: null, penaltyLevel: 0 },
    inventory: player.inventory || {},
    saveData: player.saveData || {},
    updatedAt: player.updatedAt || new Date().toISOString()
  };
}

function extractSaveUpdate(body, currentPlayer = {}) {
  const cleaned = stripSessionFields(body || {});
  const update = { lastOnline: new Date() };

  // Accept any of: { slots, role }, { characterSlot }, { saveData }, or a flat save payload.
  const slots = cleaned.slots !== undefined ? cleaned.slots : cleaned.characterSlot;
  if (slots !== undefined) {
    update.characterSlot = slots;
  }

  for (const key of SAVE_KEYS) {
    if (key === 'characterSlot') continue;
    if (cleaned[key] !== undefined) {
      update[key] = cleaned[key];
    }
  }

  if (cleaned.data && typeof cleaned.data === 'object') {
    const nested = stripSessionFields(cleaned.data);
    if (nested.slots !== undefined || nested.characterSlot !== undefined) {
      update.characterSlot = nested.slots !== undefined ? nested.slots : nested.characterSlot;
    }
    for (const key of SAVE_KEYS) {
      if (key === 'characterSlot') continue;
      if (nested[key] !== undefined) update[key] = nested[key];
    }
  }

  // Never persist 0 / invalid currencies coming from a partial or failed client save.
  const currencyMap = [
    ['coin', 'coin'], ['Coin', 'coin'],
    ['gem', 'amethyst'], ['Gem', 'amethyst'], ['amethyst', 'amethyst'],
    ['token', 'amulet'], ['Token', 'amulet'], ['amulet', 'amulet']
  ];
  const nestedBalance = cleaned.PlayerBalance || (cleaned.data && cleaned.data.PlayerBalance) || {};
  for (const [inputKey, field] of currencyMap) {
    const raw = cleaned[inputKey] !== undefined ? cleaned[inputKey] : nestedBalance[inputKey === 'coin' ? 'Coin' : inputKey === 'gem' ? 'Gem' : inputKey === 'token' ? 'Token' : inputKey];
    if (raw === undefined || raw === null || raw === '') continue;
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) {
      update[field] = normalizeCurrency(num, 5000);
    }
  }

  if (cleaned.level !== undefined || cleaned.Level !== undefined) {
    update.level = normalizeCurrency(cleaned.level ?? cleaned.Level, 100);
  }
  if (cleaned.exp !== undefined || cleaned.Exp !== undefined) {
    const rawExp = Number(cleaned.exp ?? cleaned.Exp);
    if (Number.isFinite(rawExp) && rawExp >= 0) update.exp = Math.floor(rawExp);
  }

  return update;
}

async function loadPlayerSave(steamId) {
  const player = await Player.findOne({ $or: [{ steamId }, { playerId: steamId }] }).lean();
  return player ? buildSaveDocument(player) : null;
}

async function savePlayerData(steamId, body) {
  const update = extractSaveUpdate(body);
  const player = await Player.findOneAndUpdate(
    { $or: [{ steamId }, { playerId: steamId }] },
    { $set: update, $setOnInsert: { steamId, playerId: steamId } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();
  return player ? buildSaveDocument(player) : null;
}

module.exports = {
  buildSaveDocument,
  extractSaveUpdate,
  loadPlayerSave,
  savePlayerData
};
