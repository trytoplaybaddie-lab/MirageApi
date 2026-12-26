const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Player = require('../models/Player');
const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');
const { isFreeAllEnabled, loadCatalog } = require('./inventoryService');

const DEFAULT_SKINS_PATH = path.join(__dirname, '..', '..', 'data', 'static', 'inventory', 'default-skins.json');
let _cachedDefaultSkins = null;

function loadDefaultSkins() {
  if (_cachedDefaultSkins) return _cachedDefaultSkins;
  try {
    if (fs.existsSync(DEFAULT_SKINS_PATH)) {
      _cachedDefaultSkins = JSON.parse(fs.readFileSync(DEFAULT_SKINS_PATH, 'utf8'));
      return _cachedDefaultSkins;
    }
  } catch (err) {
    console.warn('[Auth] Could not load default-skins.json:', err.message);
  }
  _cachedDefaultSkins = {};
  return _cachedDefaultSkins;
}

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

/**
 * Builds the full unlocked inventory state using string arrays per category
 * (exact format expected by the game client's Inventory & RefreshInventory* handlers).
 * Uses ONLY Mirage's own catalog.json and default-skins.json extracted from Mirage storage.
 */
function buildInventoryArraysFromCatalog() {
  const catalog = loadCatalog();
  const defaultSkins = loadDefaultSkins();
  const defaultQty = Number.parseInt(process.env.FREE_CONSUMABLE_QUANTITY || '999', 10) || 999;

  const state = {
    devAccount: false,
    characters: [],
    items: [],
    itemCounts: [],
    skins: [],
    perks: [],
    profiles: [],
    stickers: [],
    heads: [],
    backs: [],
    costumes: [],
    rituals: [],
    cosmeticconsume: [],
    bundles: [],
    poses: [],
    effects: []
  };

  for (const item of catalog) {
    const id = item.itemId;
    switch (item.category) {
      case 'character': state.characters.push(id); break;
      case 'skin': state.skins.push(id); break;
      case 'perk_active':
      case 'perk_passive': state.perks.push(id); break;
      case 'profile': state.profiles.push(id); break;
      case 'sticker': state.stickers.push(id); break;
      case 'head': state.heads.push(id); break;
      case 'back': state.backs.push(id); break;
      case 'costume': state.costumes.push(id); break;
      case 'ritual': state.rituals.push(id); break;
      case 'cosmetic': state.cosmeticconsume.push(id); break;
      case 'bundle': state.bundles.push(id); break;
      case 'pose': state.poses.push(id); break;
      case 'effect': state.effects.push(id); break;
      case 'consumable':
      case 'offering':
      case 'talisman':
      case 'curserelic':
        state.items.push(id);
        state.itemCounts.push(defaultQty);
        break;
      default:
        break;
    }
  }

  // Guarantee every character's default skin exists in inventory.skins
  const skinSet = new Set(state.skins);
  for (const skinId of Object.values(defaultSkins)) {
    if (skinId && !skinSet.has(skinId)) {
      skinSet.add(skinId);
      state.skins.push(skinId);
    }
  }

  // Guarantee default profile exists
  if (!state.profiles.includes('Profile_Default')) {
    state.profiles.unshift('Profile_Default');
  }

  return state;
}

function buildDefaultCharacterSlot() {
  const defaultSkins = loadDefaultSkins();
  const hunterChar = 'Hunter_Belle';
  const survivorChar = 'Survivor_Tim';

  return {
    hunterSlot: [
      {
        level_data: { level: 0, currenctExp: 0, totalExp: 0, nextLevelExp: 0 },
        character: hunterChar,
        perkPassive: ['None', 'None', 'None'],
        cosmetic_hat: 'None',
        cosmetic_cloth: defaultSkins[hunterChar] || 'Skin_Belle_D_Default',
        cosmetic_back: 'None',
        cosmetic_acc1: 'None',
        cosmetic_acc2: 'None',
        cosmetic_acc3: 'None',
        ritual_stand: 'None',
        ritual_ghost: 'None',
        cosmetic_pose: { victory: 'None', defeat: 'None' },
        cosmetic_effect: { spawn: 'None', kill: 'None' },
        emote: ['None', 'None', 'None', 'None']
      }
    ],
    survivorSlot: [
      {
        level_data: { level: 0, currenctExp: 0, totalExp: 0, nextLevelExp: 0 },
        character: survivorChar,
        perkPassive: ['None', 'None', 'None'],
        cosmetic_hat: 'None',
        cosmetic_cloth: defaultSkins[survivorChar] || 'Skin_Tim_D_Default',
        cosmetic_back: 'None',
        cosmetic_acc1: 'None',
        cosmetic_acc2: 'None',
        cosmetic_acc3: 'None',
        ritual_stand: 'None',
        ritual_ghost: 'None',
        cosmetic_pose: { victory: 'None', defeat: 'None' },
        cosmetic_effect: { spawn: 'None', kill: 'None' },
        emote: ['None', 'None', 'None', 'None']
      }
    ],
    characterhunteritem: hunterChar,
    characteritem: survivorChar
  };
}

function ensureDefaultSkinsOnSlots(slots = {}) {
  const defaultSkins = loadDefaultSkins();
  const normalized = { ...slots };
  for (const key of ['hunterSlot', 'survivorSlot']) {
    if (!Array.isArray(normalized[key])) continue;
    normalized[key] = normalized[key].map((slot) => {
      if (!slot || typeof slot !== 'object') return slot;
      const defaultSkin = defaultSkins[slot.character];
      if (defaultSkin && (!slot.cosmetic_cloth || slot.cosmetic_cloth === 'None')) {
        return { ...slot, cosmetic_cloth: defaultSkin };
      }
      return slot;
    });
  }
  return normalized;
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
 * Original Mirage API authentication service.
 * Returns `{ status: 1, IsOnline, correctversion, serverInfo, data: { player, serverInfo, ... } }`
 * with string-array inventory, `cosmetic_cloth` default skins from Mirage storage,
 * and `profile.display` matching the game client.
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

  const inventoryState = buildInventoryArraysFromCatalog();
  const defaultSlots = buildDefaultCharacterSlot();

  let playerData = {
    steamId: cleanSteamId,
    playerId: cleanSteamId,
    username: cleanUsername,
    displayName: cleanUsername,
    coin: 5000,
    amethyst: 5000,
    amulet: 5000,
    role: 'hunter',
    profile: {
      profileType: 1,
      display: 'Profile_Default',
      displayName: cleanUsername,
      updatedAt: now.toISOString()
    },
    characterSlot: defaultSlots,
    stickerSlot: { survivor: [], hunter: [] },
    banStatus: { isBanned: false, reason: '', until: null, penaltyLevel: 0 },
    playerRecord: { survivor: {}, hunter: {} },
    immortalData: DEFAULT_IMMORTAL_DATA,
    isOnline: true,
    lastOnline: now
  };

  let serverInfo = {
    correctversion: true,
    serverVersion: '1.0.6.0',
    ServerDevVersion: '0.0.0.1',
    IsOnline: true,
    IsDevOnline: false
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
            profile: {
              profileType: 1,
              display: 'Profile_Default',
              displayName: cleanUsername,
              updatedAt: now.toISOString()
            },
            coin: 5000,
            amethyst: 5000,
            amulet: 5000,
            characterSlot: defaultSlots,
            role: 'hunter',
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
            inventory: freeAll ? inventoryState : {},
            immortalData: DEFAULT_IMMORTAL_DATA,
            auth: [{ authType: 'STEAM', extId: cleanSteamId, authAt: now.toISOString() }]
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
    if (player) playerData = player;
  }

  const profileObj = {
    profileType: (playerData.profile && playerData.profile.profileType) || 1,
    display: (playerData.profile && playerData.profile.display) || 'Profile_Default',
    displayName: (playerData.profile && playerData.profile.displayName) || playerData.displayName || cleanUsername,
    updatedAt: (playerData.profile && playerData.profile.updatedAt) || now.toISOString()
  };

  const baseSlots =
    playerData.characterSlot &&
    typeof playerData.characterSlot === 'object' &&
    (playerData.characterSlot.characterhunteritem || playerData.characterSlot.characteritem)
      ? playerData.characterSlot
      : defaultSlots;
  const savedSlots = ensureDefaultSkinsOnSlots(baseSlots);

  const responsePlayer = {
    auth: [{ authType: 'STEAM', extId: cleanSteamId, authAt: now.toISOString() }],
    steamId: cleanSteamId,
    playerId: playerData.playerId || cleanSteamId,
    session_token: sessionToken,
    profile: profileObj,
    coin: playerData.coin ?? 5000,
    amethyst: playerData.amethyst ?? 5000,
    amulet: playerData.amulet ?? 5000,
    characterSlot: savedSlots,
    role: playerData.role || 'hunter',
    banStatus: playerData.banStatus || { isBanned: false, reason: '', until: null, penaltyLevel: 0 },
    playerRecord: playerData.playerRecord || { survivor: {}, hunter: {} },
    stickerSlot: playerData.stickerSlot || { survivor: [], hunter: [] },
    inventory: freeAll ? inventoryState : (playerData.inventory || inventoryState),
    immortalData: playerData.immortalData || DEFAULT_IMMORTAL_DATA,
    isOnline: true,
    lastOnline: now.toISOString()
  };

  return {
    status: 1,
    IsOnline: serverInfo.IsOnline,
    isOnline: serverInfo.IsOnline,
    IsDevOnline: serverInfo.IsDevOnline,
    correctversion: serverInfo.correctversion,
    serverVersion: serverInfo.serverVersion,
    ServerDevVersion: serverInfo.ServerDevVersion,
    serverInfo,
    serverinfo: serverInfo,
    data: {
      player: responsePlayer,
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

module.exports = {
  loginStarter,
  extractSteamId,
  loadDefaultSkins,
  buildInventoryArraysFromCatalog
};
