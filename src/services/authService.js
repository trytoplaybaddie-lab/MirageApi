const crypto = require('crypto');
const Player = require('../models/Player');
const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');
const { isFreeAllEnabled, loadCatalog } = require('./inventoryService');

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

function buildOwnershipMap(items, qty = 1) {
  const map = {};
  for (const id of items) {
    map[id] = qty;
  }
  return map;
}

function buildInventoryMapsFromCatalog() {
  const catalog = loadCatalog();
  const defaultQty = Number.parseInt(process.env.FREE_CONSUMABLE_QUANTITY || '999', 10) || 999;

  const grouped = {
    characters: [],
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
    effects: [],
    items: []
  };

  for (const item of catalog) {
    const id = item.itemId;
    switch (item.category) {
      case 'character': grouped.characters.push(id); break;
      case 'skin': grouped.skins.push(id); break;
      case 'perk_active':
      case 'perk_passive': grouped.perks.push(id); break;
      case 'profile': grouped.profiles.push(id); break;
      case 'sticker': grouped.stickers.push(id); break;
      case 'head': grouped.heads.push(id); break;
      case 'back': grouped.backs.push(id); break;
      case 'costume': grouped.costumes.push(id); break;
      case 'ritual': grouped.rituals.push(id); break;
      case 'cosmetic': grouped.cosmeticconsume.push(id); break;
      case 'bundle': grouped.bundles.push(id); break;
      case 'pose': grouped.poses.push(id); break;
      case 'effect': grouped.effects.push(id); break;
      case 'consumable':
      case 'offering':
      case 'talisman':
      case 'curserelic':
        grouped.items.push(id);
        break;
      default:
        break;
    }
  }

  return {
    characters: buildOwnershipMap(grouped.characters, 1),
    skins: buildOwnershipMap(grouped.skins, 1),
    perks: buildOwnershipMap(grouped.perks, 1),
    profiles: buildOwnershipMap(grouped.profiles, 1),
    stickers: buildOwnershipMap(grouped.stickers, 1),
    heads: buildOwnershipMap(grouped.heads, 1),
    backs: buildOwnershipMap(grouped.backs, 1),
    costumes: buildOwnershipMap(grouped.costumes, 1),
    rituals: buildOwnershipMap(grouped.rituals, defaultQty),
    cosmeticconsume: buildOwnershipMap(grouped.cosmeticconsume, 1),
    bundles: buildOwnershipMap(grouped.bundles, 1),
    poses: buildOwnershipMap(grouped.poses, 1),
    effects: buildOwnershipMap(grouped.effects, 1),
    items: buildOwnershipMap(grouped.items, defaultQty)
  };
}

function buildDefaultCharacterSlot() {
  return {
    hunterSlot: [
      {
        level_data: { level: 0, currenctExp: 0, totalExp: 0, nextLevelExp: 0 },
        character: 'Hunter_Belle',
        perkPassive: ['None', 'None', 'None'],
        cosmetic_hat: 'None',
        cosmetic_cloth: 'None',
        cosmetic_back: 'None',
        cosmetic_acc1: 'None',
        cosmetic_acc2: 'None',
        cosmetic_acc3: 'None',
        ritual_stand: 'None',
        ritual_ghost: 'None',
        cosmetic_pose: { victory: 'None', defeat: 'None' },
        cosmetic_effect: { spawn: 'None', kill: 'None' },
        skin: 'Skin_Belle_D_Default',
        emote: ['None', 'None', 'None', 'None']
      }
    ],
    survivorSlot: [
      {
        level_data: { level: 0, currenctExp: 0, totalExp: 0, nextLevelExp: 0 },
        character: 'Survivor_Tim',
        perkPassive: ['None', 'None', 'None'],
        cosmetic_hat: 'None',
        cosmetic_cloth: 'None',
        cosmetic_back: 'None',
        cosmetic_acc1: 'None',
        cosmetic_acc2: 'None',
        cosmetic_acc3: 'None',
        ritual_stand: 'None',
        ritual_ghost: 'None',
        cosmetic_pose: { victory: 'None', defeat: 'None' },
        cosmetic_effect: { spawn: 'None', kill: 'None' },
        skin: 'Skin_Tim_D_Default',
        emote: ['None', 'None', 'None', 'None']
      }
    ],
    characterhunteritem: 'Hunter_Belle',
    characteritem: 'Survivor_Tim'
  };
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
 * Returns the exact `{ status: 1, data: { player: { ... } } }` envelope
 * with map-based inventory ownership (`{ itemId: qty }`) and proper profile shape
 * (`{ profileType, display, displayName, updatedAt }`).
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

  const inventoryMaps = buildInventoryMapsFromCatalog();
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
          inventory: freeAll ? inventoryMaps : {},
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

  const savedSlots =
    playerData.characterSlot &&
    typeof playerData.characterSlot === 'object' &&
    (playerData.characterSlot.characterhunteritem || playerData.characterSlot.characteritem)
      ? playerData.characterSlot
      : defaultSlots;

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
    inventory: freeAll ? inventoryMaps : (playerData.inventory || {}),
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

module.exports = { loginStarter, extractSteamId, buildInventoryMapsFromCatalog };
