const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const Player = require('../models/Player');
const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');
const { isFreeAllEnabled } = require('./inventoryService');
const inventoryAll = require('../utils/inventoryall');
const { buildMaxCharacterLevelData } = require('./levelService');

const DEFAULT_SKINS_PATH = path.join(__dirname, '..', '..', 'data', 'static', 'inventory', 'default-skins.json');
let _cachedDefaultSkins = null;

function loadDefaultSkins() {
  return inventoryAll.loadDefaultSkins();
}

function getSessionTTLMs() {
  const hours = Number.parseFloat(process.env.SESSION_TTL_HOURS || '24');
  const safeHours = Number.isNaN(hours) || hours <= 0 ? 24 : hours;
  return safeHours * 60 * 60 * 1000;
}

const _steamNameCache = new Map();

async function fetchSteamPersonaName(steamId) {
  if (!steamId || !/^7656119\d{10}$/.test(steamId)) return null;
  const cached = _steamNameCache.get(steamId);
  if (cached && Date.now() - cached.ts < 30 * 60 * 1000) {
    return cached.name;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const apiKey = process.env.STEAM_API_KEY;
    if (apiKey) {
      const res = await fetch(
        `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(apiKey)}&steamids=${encodeURIComponent(steamId)}`,
        { signal: controller.signal }
      );
      if (res.ok) {
        const json = await res.json();
        const persona = json?.response?.players?.[0]?.personaname;
        if (persona && String(persona).trim()) {
          const name = String(persona).trim();
          _steamNameCache.set(steamId, { name, ts: Date.now() });
          return name;
        }
      }
    }

    const xmlRes = await fetch(`https://steamcommunity.com/profiles/${encodeURIComponent(steamId)}/?xml=1`, {
      signal: controller.signal,
      headers: { 'User-Agent': 'MirageApi/1.0' }
    });
    if (xmlRes.ok) {
      const xml = await xmlRes.text();
      const cdataMatch = xml.match(/<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/i);
      const plainMatch = xml.match(/<steamID>([^<]+)<\/steamID>/i);
      const name = (cdataMatch ? cdataMatch[1] : (plainMatch ? plainMatch[1] : '')).trim();
      if (name) {
        _steamNameCache.set(steamId, { name, ts: Date.now() });
        return name;
      }
    }
  } catch {
    // Never block login if Steam profile lookup times out
  } finally {
    clearTimeout(timer);
  }
  return null;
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
  return inventoryAll.getInventoryAll();
}

function buildHunterSlotEntry(character, defaultSkins) {
  return {
    level_data: buildMaxCharacterLevelData(),
    character,
    perkPassive: ['None', 'None', 'None'],
    cosmetic_hat: 'None',
    cosmetic_cloth: defaultSkins[character] || 'None',
    cosmetic_back: 'None',
    cosmetic_acc1: 'None',
    cosmetic_acc2: 'None',
    cosmetic_acc3: 'None',
    ritual_stand: 'None',
    ritual_ghost: 'None',
    cosmetic_pose: {
      cosmetic_pose_victory: 'None',
      cosmetic_pose_dead: 'None'
    },
    cosmetic_emote: {
      cosmetic_emote_00: 'None',
      cosmetic_emote_01: 'None',
      cosmetic_emote_02: 'None',
      cosmetic_emote_03: 'None',
      cosmetic_emote_04: 'None',
      cosmetic_emote_05: 'None',
      cosmetic_emote_06: 'None',
      cosmetic_emote_07: 'None'
    },
    cosmetic_effect: {
      cosmetic_effect_transform: 'None',
      cosmetic_effect_dead: 'None',
      cosmetic_effect_kill: 'None'
    },
    item: {
      item_offering: 'None',
      item_talisman: 'None'
    },
    skill: {
      skill_curse: 'None'
    }
  };
}

function buildSurvivorSlotEntry(character, defaultSkins) {
  return {
    level_data: buildMaxCharacterLevelData(),
    character,
    perkPassive: ['None', 'None', 'None'],
    cosmetic_hat: 'None',
    cosmetic_cloth: defaultSkins[character] || 'None',
    cosmetic_back: 'None',
    cosmetic_item: {
      cosmetic_Item_rattan: 'None',
      cosmetic_Item_chaplet: 'None',
      cosmetic_Item_energywater: 'None',
      cosmetic_Item_syringe: 'None',
      cosmetic_Item_holywater: 'None',
      cosmetic_Item_holyrice: 'None',
      cosmetic_Item_sigilscroll: 'None',
      cosmetic_Item_sacredthread: 'None'
    },
    cosmetic_pose: {
      cosmetic_pose_victory: 'None',
      cosmetic_pose_dead: 'None'
    },
    cosmetic_emote: {
      cosmetic_emote_00: 'None',
      cosmetic_emote_01: 'None',
      cosmetic_emote_02: 'None',
      cosmetic_emote_03: 'None',
      cosmetic_emote_04: 'None',
      cosmetic_emote_05: 'None',
      cosmetic_emote_06: 'None',
      cosmetic_emote_07: 'None'
    },
    cosmetic_effect: {
      cosmetic_effect_dead: 'None'
    },
    item: {
      item_offering: 'None',
      item_talisman: 'None'
    },
    skill: {
      skill_relic: 'None'
    }
  };
}

function buildDefaultCharacterSlot() {
  const defaultSkins = loadDefaultSkins();
  const inv = buildInventoryArraysFromCatalog();
  const characters = Array.isArray(inv.characters) ? inv.characters : [];
  const hunters = characters.filter((id) => id.startsWith('Hunter_'));
  const survivors = characters.filter((id) => id.startsWith('Survivor_'));

  return {
    hunterSlot: hunters.map((id) => buildHunterSlotEntry(id, defaultSkins)),
    survivorSlot: survivors.map((id) => buildSurvivorSlotEntry(id, defaultSkins)),
    characterhunteritem: hunters.includes('Hunter_Belle') ? 'Hunter_Belle' : (hunters[0] || 'Hunter_Belle'),
    characteritem: survivors.includes('Survivor_Tim') ? 'Survivor_Tim' : (survivors[0] || 'Survivor_Tim')
  };
}

function ensureDefaultSkinsOnSlots(slots = {}) {
  const defaultSkins = loadDefaultSkins();
  const normalized = { ...slots };
  for (const key of ['hunterSlot', 'survivorSlot']) {
    if (!Array.isArray(normalized[key])) continue;
    const isHunter = key === 'hunterSlot';
    normalized[key] = normalized[key]
      .filter((slot) => slot?.character !== 'Survivor_Tim_Tutorial')
      .map((slot) => {
      if (!slot || typeof slot !== 'object' || !slot.character) return slot;
      const template = isHunter
        ? buildHunterSlotEntry(slot.character, defaultSkins)
        : buildSurvivorSlotEntry(slot.character, defaultSkins);
      const defaultSkin = defaultSkins[slot.character];
      const merged = { ...template, ...slot };
      merged.level_data = buildMaxCharacterLevelData();
      if (defaultSkin && (!merged.cosmetic_cloth || merged.cosmetic_cloth === 'None')) {
        merged.cosmetic_cloth = defaultSkin;
      }
      if (!merged.cosmetic_pose || typeof merged.cosmetic_pose !== 'object' || !('cosmetic_pose_victory' in merged.cosmetic_pose)) {
        merged.cosmetic_pose = template.cosmetic_pose;
      }
      if (!merged.cosmetic_emote || typeof merged.cosmetic_emote !== 'object') {
        merged.cosmetic_emote = template.cosmetic_emote;
      }
      if (!merged.cosmetic_effect || typeof merged.cosmetic_effect !== 'object' || !('cosmetic_effect_dead' in merged.cosmetic_effect)) {
        merged.cosmetic_effect = template.cosmetic_effect;
      }
      if (!merged.item || typeof merged.item !== 'object') {
        merged.item = template.item;
      }
      if (!merged.skill || typeof merged.skill !== 'object') {
        merged.skill = template.skill;
      }
      return merged;
    });
  }
  return normalized;
}

function buildRelicAndCurseList(inventoryState) {
  const items = Array.isArray(inventoryState && inventoryState.items) ? inventoryState.items : [];
  return items
    .filter((id) => id.startsWith('Relic_') || id.startsWith('Curse_'))
    .map((id) => ({
      ShortCode: id,
      Level: 4,
      MaxDurability: 20,
      CurrentDurability: 20
    }));
}

const DEFAULT_HUNTER_RECORD = {
  eliminate: 0,
  matchplayed: 0,
  score: 0,
  souls: 0,
  leave: 0,
  eliminateOBT2: 0,
  matchplayedOBT2: 0,
  scoreOBT2: 0,
  soulsOBT2: 0,
  leaveOBT2: 0,
  scoreWardenPunishment: 0,
  scoreWardenChase: 0,
  scoreWardenCompleteObjective: 0,
  scoreWardenRampage: 0
};

const DEFAULT_SURVIVOR_RECORD = {
  eliminate: 0,
  escape: 0,
  matchplayed: 0,
  score: 0,
  leave: 0,
  eliminateOBT2: 0,
  escapeOBT2: 0,
  matchplayedOBT2: 0,
  scoreOBT2: 0,
  leaveOBT2: 0,
  scoreVisitorCompleteObjective: 0,
  scoreVisitorDecoy: 0,
  scoreVisitorUseItem: 0,
  scoreVisitorAssist: 0
};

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
  const steamPersonaName = await fetchSteamPersonaName(cleanSteamId);
  const cleanUsername = rawName || steamPersonaName || cleanSteamId;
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
    IsDevOnline: false,
    AnnouncementVersion: '1.0.0',
    AnnouncementOnline: 'Welcome to HSHO:Mirage Private Server!',
    AnnouncementOffline: '',
    ActivePopUp: true,
    clientPatch: 0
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
            ...(steamPersonaName ? { displayName: steamPersonaName } : {}),
            isOnline: true,
            lastOnline: now
          },
          $setOnInsert: {
            playerId: cleanSteamId,
            ...(steamPersonaName ? {} : { displayName: cleanUsername }),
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
        IsDevOnline: doc.IsDevOnline ?? false,
        AnnouncementVersion: doc.AnnouncementVersion || '1.0.0',
        AnnouncementOnline: doc.AnnouncementOnline !== undefined ? doc.AnnouncementOnline : 'Welcome to HSHO:Mirage Private Server!',
        AnnouncementOffline: doc.AnnouncementOffline || '',
        ActivePopUp: doc.ActivePopUp ?? true,
        clientPatch: doc.clientPatch ?? 0
      };
    }
    if (player) {
      playerData = player;
      if (steamPersonaName && (!player.profile || player.profile.displayName !== steamPersonaName)) {
        Player.updateOne(
          { steamId: cleanSteamId },
          { $set: { 'profile.displayName': steamPersonaName } }
        ).catch(() => {});
        playerData = {
          ...player,
          displayName: steamPersonaName,
          profile: { ...(player.profile || {}), displayName: steamPersonaName }
        };
      }
    }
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

  const inventoryWithAmounts = {
    ...inventoryState,
    lootBoxAmount: 50,
    bulletAmount: 50
  };
  const relicAndCurse = buildRelicAndCurseList(inventoryState);

  const responsePlayer = {
    _id: cleanSteamId,
    auth: [{
      authType: 'STEAM',
      extId: cleanSteamId,
      extraInfo: {
        microTxn: {
          state: '',
          country: '',
          currency: '',
          status: 'Active'
        }
      },
      authAt: now.toISOString()
    }],
    steamId: cleanSteamId,
    playerId: playerData.playerId || cleanSteamId,
    session_token: sessionToken,
    profile: profileObj,
    coin: playerData.coin ?? 5000,
    amethyst: playerData.amethyst ?? 5000,
    amulet: playerData.amulet ?? 5000,
    Coin: playerData.coin ?? 5000,
    Gem: playerData.amethyst ?? 5000,
    Token: playerData.amulet ?? 5000,
    characterSlot: savedSlots,
    role: playerData.role || 'hunter',
    banStatus: playerData.banStatus || { isBanned: false, reason: '', until: null, penaltyLevel: 0 },
    playerRecord: playerData.playerRecord || { survivor: {}, hunter: {} },
    playerRecordHunter: (playerData.playerRecord && playerData.playerRecord.hunter && Object.keys(playerData.playerRecord.hunter).length > 0)
      ? { ...DEFAULT_HUNTER_RECORD, ...playerData.playerRecord.hunter }
      : DEFAULT_HUNTER_RECORD,
    playerRecordSurvivor: (playerData.playerRecord && playerData.playerRecord.survivor && Object.keys(playerData.playerRecord.survivor).length > 0)
      ? { ...DEFAULT_SURVIVOR_RECORD, ...playerData.playerRecord.survivor }
      : DEFAULT_SURVIVOR_RECORD,
    stickerSlot: playerData.stickerSlot || { survivor: [], hunter: [] },
    inventory: freeAll ? inventoryWithAmounts : { ...(playerData.inventory || inventoryState), lootBoxAmount: 50, bulletAmount: 50 },
    immortalData: playerData.immortalData || DEFAULT_IMMORTAL_DATA,
    relicAndCurse,
    firstPayReward: true,
    isNewPlayer: false,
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
      session_token: sessionToken,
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
