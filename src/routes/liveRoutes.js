const express = require('express');
const fs = require('fs');
const path = require('path');
const Player = require('../models/Player');
const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');
const authService = require('../services/authService');
const inventoryService = require('../services/inventoryService');
const inventoryAll = require('../utils/inventoryall');
const currencyService = require('../services/currencyService');
const saveDataService = require('../services/saveDataService');
const matchmakingService = require('../services/matchmakingService');
const levelService = require('../services/levelService');
const { getCachedServerInfoDoc } = require('../services/broadcastCache');
const { sendCachedJson } = require('../middleware/commonMiddleware');
const liveExtendedRoutes = require('./liveExtendedRoutes');
const { resolvePlayerByToken } = require('../middleware/authMiddleware');

const router = express.Router();
const STATIC_DIR = path.join(__dirname, '..', '..', 'data', 'static');

function readStaticJson(relPath, fallback) {
  try {
    const full = path.join(STATIC_DIR, relPath);
    if (!fs.existsSync(full)) return fallback;
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch {
    return fallback;
  }
}

async function getPlayerFromRequest(req, res) {
  if (!getDBStatus().connected) {
    res.status(503).json({ status: 0, error: 'database_disconnected' });
    return null;
  }
  const resolved = await resolvePlayerByToken(req);
  if (!resolved.player) {
    res.status(401).json({ status: 0, error: resolved.message, errorCode: resolved.error });
    return null;
  }
  return resolved.player;
}

function buildServerInfoDoc(doc) {
  if (!doc) {
    return {
      correctversion: true,
      serverVersion: '1.0.6.0',
      ServerDevVersion: '0.0.0.1',
      IsOnline: true,
      IsDevOnline: false,
      AnnouncementVersion: '1.0.0',
      AnnouncementOnline: 'ยินดีต้อนรับเข้าสู่Mirage! หากพบเจอปัญหาอะไรสามารถแจ้งได้ในดิสคอส! Welcome to Mirage! If you run into any issues, feel free to let us know on Discord!',
      AnnouncementOffline: '',
      ActivePopUp: true,
      clientPatch: 0
    };
  }
  return {
    correctversion: doc.correctversion ?? true,
    serverVersion: doc.serverVersion || doc.version || '1.0.6.0',
    ServerDevVersion: doc.ServerDevVersion || '0.0.0.1',
    IsOnline: doc.IsOnline ?? true,
    IsDevOnline: doc.IsDevOnline ?? false,
    AnnouncementVersion: doc.AnnouncementVersion || '1.0.0',
    AnnouncementOnline: doc.AnnouncementOnline !== undefined ? doc.AnnouncementOnline : 'ยินดีต้อนรับเข้าสู่Mirage! หากพบเจอปัญหาอะไรสามารถแจ้งได้ในดิสคอส! Welcome to Mirage! If you run into any issues, feel free to let us know on Discord!',
    AnnouncementOffline: doc.AnnouncementOffline || '',
    ActivePopUp: doc.ActivePopUp ?? true,
    clientPatch: doc.clientPatch ?? 0
  };
}

// ---------- AUTH & VERSION ----------

router.post('/player/authen', async (req, res, next) => {
  try {
    const result = await authService.loginStarter(req.body || {}, req.headers || {});
    return res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

router.all('/player/gameplay/checkversion', async (_req, res, next) => {
  try {
    const doc = await getCachedServerInfoDoc();
    const serverInfo = buildServerInfoDoc(doc);
    return res.status(200).json({
      status: serverInfo.IsOnline ? 1 : 0,
      data: { serverInfo },
      error: serverInfo.IsOnline ? null : 'Server cannot be played during maintenance'
    });
  } catch (err) {
    next(err);
  }
});

router.all('/player/gameplay/authenstatus', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      return res.status(200).json({
        status: 1,
        authenticated: true,
        steamId: resolved.player.steamId,
        data: { authenticated: true, steamId: resolved.player.steamId }
      });
    }
  }
  return res.status(200).json({ status: 1, authenticated: true });
});

// ---------- INVENTORY & ITEMS (FAST, NO DUPLICATION) ----------

function buildCompactInventoryByCategory() {
  const catalog = inventoryService.loadCatalog();
  const byCat = {};
  for (const item of catalog) {
    if (!byCat[item.category]) byCat[item.category] = [];
    byCat[item.category].push(item.itemId);
  }
  return {
    characters: byCat.character || [],
    skins: byCat.skin || [],
    costumes: byCat.costume || [],
    heads: byCat.head || [],
    backs: byCat.back || [],
    cosmetics: byCat.cosmetic || [],
    perkActive: byCat.perk_active || [],
    perkPassive: byCat.perk_passive || [],
    perks: [...(byCat.perk_active || []), ...(byCat.perk_passive || [])],
    consumables: byCat.consumable || [],
    curseRelics: byCat.curserelic || [],
    offerings: byCat.offering || [],
    rituals: byCat.ritual || [],
    talismans: byCat.talisman || [],
    effects: byCat.effect || [],
    emotes: byCat.emote || [],
    poses: byCat.pose || [],
    profiles: byCat.profile || [],
    stickers: byCat.sticker || [],
    bundles: byCat.bundle || [],
    currencies: byCat.currency || []
  };
}

// Original Mirage API inventory/getAll returning string arrays per category + MongoDB currencies
// (matching HSURGameInstance::RefreshInventoryCharacters -> GetStringArrayField)
router.all('/player/inventory/getAll', async (req, res) => {
  const state = inventoryAll.getInventoryAll();
  let coin = 5000;
  let amethyst = 5000;
  let amulet = 5000;

  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      coin = resolved.player.coin ?? 5000;
      amethyst = resolved.player.amethyst ?? 5000;
      amulet = resolved.player.amulet ?? 5000;
    }
  }

  return res.status(200).json({
    status: 1,
    data: {
      ...state,
      lootBoxAmount: 50,
      bulletAmount: 50,
      coin,
      amethyst,
      amulet,
      Coin: coin,
      Gem: amethyst,
      Token: amulet
    }
  });
});

// Item catalog in the exact paginated object shape expected by the game client:
// { status: 1, data: { next: {}, previous: {}, totalDocument, items: [{ _id, shortCode, title, description, tags, isActive, ... }] } }
// Built strictly from Mirage's own clean inventory-bundle.json via inventoryAll.
const ITEM_TYPE_BY_BUCKET = {
  characters: 1,
  skins: 2,
  perks: 3,
  profiles: 4,
  stickers: 6,
  heads: 7,
  backs: 8,
  costumes: 9,
  rituals: 10,
  cosmeticconsume: 11,
  bundles: 12,
  poses: 13,
  effects: 14,
  emotes: 15,
  items: null
};

function buildTagsForBucket(bucket, itemId) {
  const lower = String(itemId).toLowerCase();
  const tags = new Set();

  if (bucket === 'characters') tags.add('character');
  else if (bucket === 'skins') tags.add('skin');
  else if (bucket === 'perks') tags.add('perk');
  else if (bucket === 'profiles') tags.add('profile');
  else if (bucket === 'stickers') tags.add('sticker');
  else if (bucket === 'heads') tags.add('head');
  else if (bucket === 'backs') tags.add('back');
  else if (bucket === 'costumes') tags.add('costume');
  else if (bucket === 'rituals') tags.add('ritual');
  else if (bucket === 'cosmeticconsume') tags.add('cosmetic');
  else if (bucket === 'bundles') tags.add('bundle');
  else if (bucket === 'poses') tags.add('pose');
  else if (bucket === 'effects') tags.add('effect');
  else if (bucket === 'emotes') tags.add('emote');
  else tags.add('item');

  const isHunter = lower.includes('hunter') || lower.includes('warden') || lower.includes('_hun_');
  const isSurvivor = lower.includes('survivor') || lower.includes('visitor') || lower.includes('_sur_');
  if (isHunter) tags.add('hunter');
  if (isSurvivor) tags.add('survivor');
  if (bucket === 'perks') {
    if (isHunter) tags.add('perkhunter');
    if (isSurvivor) tags.add('perksurvivor');
  }
  if (lower.startsWith('curse_')) {
    tags.add('curse');
    tags.add('hunter');
  }
  if (lower.startsWith('relic_')) {
    tags.add('relic');
    tags.add('survivor');
  }

  return [...tags];
}

let _listAllJsonCache = null;
let _listAllCountRef = -1;
function handleListAllItems(_req, res) {
  const state = inventoryAll.getInventoryAll();
  const totalCheck = state.characters.length + state.skins.length + state.perks.length + state.items.length;

  if (!_listAllJsonCache || _listAllCountRef !== totalCheck) {
    const items = [];
    const seen = new Set();
    const buckets = [
      'characters', 'skins', 'perks', 'profiles', 'stickers',
      'heads', 'backs', 'costumes', 'rituals', 'cosmeticconsume',
      'bundles', 'poses', 'effects', 'emotes', 'items'
    ];

    for (const bucket of buckets) {
      const list = Array.isArray(state[bucket]) ? state[bucket] : [];
      const itemType = ITEM_TYPE_BY_BUCKET[bucket] ?? null;
      for (const id of list) {
        if (!id || seen.has(id)) continue;
        seen.add(id);
        items.push({
          _id: id,
          title: id,
          description: id,
          shortCode: id,
          tags: buildTagsForBucket(bucket, id),
          isActive: true,
          thumbnailPath: '',
          itemType,
          currencyCostMap: null,
          compensable: false,
          compensateValue: { shortCode: 'Amulet', amount: 0 }
        });
      }
    }

    _listAllJsonCache = JSON.stringify({
      status: 1,
      data: {
        next: {},
        previous: {},
        totalDocument: items.length,
        items
      }
    });
    _listAllCountRef = totalCheck;
  }
  return sendCachedJson(req, res, _listAllJsonCache, 300);
}
router.all('/item/listall', handleListAllItems);
router.all('/ilem/listall', handleListAllItems);

router.all('/player/characters/get', (_req, res) => {
  const list = inventoryService.getItemsByCategory('character');
  return res.json({ status: 1, count: list.length, data: list });
});
router.all('/player/skins/get', (_req, res) => {
  const list = inventoryService.getItemsByCategory('skin');
  return res.json({ status: 1, count: list.length, data: list });
});
router.all('/player/curserelic/get', (_req, res) => {
  const inv = inventoryAll.getInventoryAll();
  const items = Array.isArray(inv.items) ? inv.items : [];
  const data = items
    .filter((id) => id.startsWith('Curse_') || id.startsWith('Relic_'))
    .map((id) => ({
      ShortCode: id,
      Level: 4,
      MaxDurability: 20,
      CurrentDurability: 20
    }));
  return res.json({ status: 1, error: null, data });
});
router.all('/player/perks/get', (_req, res) => {
  const perks = readStaticJson('exprk/perks.json', []);
  return res.json({ status: 1, count: perks.length, data: perks });
});

// EXP / Perk table (fixed HTTP 404)
router.all(['/exprk/api/table', '/exprk/api/get', '/exprk/table'], (_req, res) => {
  const perks = readStaticJson('exprk/perks.json', []);
  const table = Array.from({ length: 100 }, (_, i) => ({
    level: i + 1,
    exp: (i + 1) * 1000,
    totalExp: (i + 1) * (i + 2) * 500
  }));
  return res.json({ status: 1, data: { table, perks } });
});

// ---------- CHARACTER SLOT, PROFILE, STICKER, CURRENCY ----------

// Matches the exact real game payload captured in api-requests.log:
// { slots: { hunterSlot: [], survivorSlot: [], characterhunteritem: "Hunter_Belle", characteritem: "Survivor_Tim" }, role: "hunter" }
router.all('/player/characterslot/get', async (req, res) => {
  const defaultSlots = {
    hunterSlot: [],
    survivorSlot: [],
    characterhunteritem: 'Hunter_Belle',
    characteritem: 'Survivor_Tim'
  };
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      const saved = resolved.player.characterSlot && typeof resolved.player.characterSlot === 'object'
        ? resolved.player.characterSlot
        : defaultSlots;
      const role = resolved.player.role || 'survivor';
      return res.status(200).json({
        status: 1,
        error: null,
        slots: saved,
        characterSlot: saved,
        role,
        data: { slots: saved, characterSlot: saved, role }
      });
    }
  }
  return res.status(200).json({
    status: 1,
    error: null,
    slots: defaultSlots,
    characterSlot: defaultSlots,
    role: 'survivor',
    data: { slots: defaultSlots, characterSlot: defaultSlots, role: 'survivor' }
  });
});

// Clean save of body.slots + body.role directly into MongoDB players.characterSlot
router.all('/player/characterslot/edit', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    console.log('[CharacterSlot EDIT] keys:', Object.keys(body).join(', '));
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const update = saveDataService.extractSaveUpdate(body, player);
    if (update.characterSlot === undefined) {
      update.characterSlot = body;
    }

    await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $set: update },
      { new: false }
    );

    return res.status(200).json({
      status: 1,
      error: null,
      message: 'slot updated'
    });
  } catch (err) {
    next(err);
  }
});

// ---------- FULL PLAYER SAVE DATA (PERSISTED IN MONGODB) ----------
// Game save payloads (characterSlot, currencies, profile, stickers, play records,
// immortal items, custom saveData blob) are stored on the player document.
async function handleSaveLoad(req, res, next) {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;
    return res.status(200).json(saveDataService.buildSaveDocument(player));
  } catch (err) {
    next(err);
  }
}

async function handleSaveWrite(req, res, next) {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;
    const update = saveDataService.extractSaveUpdate(req.body || {}, player);
    await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $set: update },
      { new: false }
    );
    const saved = await Player.findOne({ steamId: player.steamId }).lean();
    return res.status(200).json({
      ...saveDataService.buildSaveDocument(saved || player),
      message: 'save data updated'
    });
  } catch (err) {
    next(err);
  }
}

router.get(['/player/save/get', '/player/save/load', '/player/data/get', '/player/savedata/get', '/player/save', '/player/data'], handleSaveLoad);
router.all(['/player/save/get', '/player/save/load', '/player/data/get', '/player/savedata/get'], handleSaveLoad);

router.post(['/player/save/set', '/player/save/save', '/player/save/update', '/player/data/save', '/player/data/set', '/player/savedata/set', '/player/savedata/save', '/player/save', '/player/data'], handleSaveWrite);
router.put(['/player/save/set', '/player/save/save', '/player/save/update', '/player/data/save', '/player/data/set', '/player/savedata/set', '/player/savedata/save', '/player/save', '/player/data'], handleSaveWrite);

router.all(['/player/gameplay/save', '/player/gameplay/load'], async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;
    if (req.path.endsWith('/save') && req.body && Object.keys(req.body).length > 1) {
      const update = saveDataService.extractSaveUpdate(req.body, player);
      await Player.findOneAndUpdate({ steamId: player.steamId }, { $set: update });
    }
    const saved = await Player.findOne({ steamId: player.steamId }).lean();
    return res.status(200).json(saveDataService.buildSaveDocument(saved || player));
  } catch (err) {
    next(err);
  }
});

router.all('/player/profile/get', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      return res.status(200).json({
        status: 1,
        data: {
          steamId: resolved.player.steamId,
          displayName: resolved.player.displayName || resolved.player.username,
          profile: resolved.player.profile || {},
          ...currencyService.buildBalanceObject(resolved.player),
          stickerSlot: resolved.player.stickerSlot || {}
        }
      });
    }
  }
  return res.status(200).json({ status: 1, data: { profile: {}, ...currencyService.buildBalanceObject(null) } });
});

router.all('/player/profile/edit', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    console.log('[Profile EDIT] keys:', Object.keys(body).join(', '));
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const cleaned = { ...body };
    delete cleaned.session_token;
    delete cleaned.sessionToken;
    delete cleaned.token;

    const update = { lastOnline: new Date() };
    if (cleaned.profile !== undefined) update.profile = cleaned.profile;
    else if (Object.keys(cleaned).length > 0) update.profile = { ...(player.profile || {}), ...cleaned };
    if (cleaned.displayName !== undefined || cleaned.name !== undefined) {
      update.displayName = String(cleaned.displayName || cleaned.name).trim();
    }

    await Player.findOneAndUpdate({ steamId: player.steamId }, { $set: update });
    return res.status(200).json({ status: 1, error: null, message: 'profile updated' });
  } catch (err) {
    next(err);
  }
});

router.all('/player/sticker/get', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      return res.status(200).json({ status: 1, data: { stickerSlot: resolved.player.stickerSlot || {} } });
    }
  }
  return res.status(200).json({ status: 1, data: { stickerSlot: {} } });
});

router.all('/player/sticker/edit', async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const nextStickerSlot = body.stickerSlot !== undefined ? body.stickerSlot : (body.stickers !== undefined ? body.stickers : body);

    await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $set: { stickerSlot: nextStickerSlot, lastOnline: new Date() } }
    );
    return res.status(200).json({ status: 1, error: null, message: 'sticker updated' });
  } catch (err) {
    next(err);
  }
});

router.all('/player/playerstat/get', async (req, res) => {
  let balance = currencyService.buildBalanceObject(null);
  let playerRecord = {};
  let levelInfo = levelService.getNormalizedPlayerLevel(null);
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      balance = currencyService.buildBalanceObject(resolved.player);
      playerRecord = resolved.player.playerRecord || {};
      levelInfo = levelService.getNormalizedPlayerLevel(resolved.player);
    }
  }
  return res.status(200).json({
    status: 1,
    ...balance,
    Level: levelInfo.level,
    Exp: levelInfo.exp,
    NextLevelExp: levelInfo.nextLevelExp,
    level: levelInfo.level,
    exp: levelInfo.exp,
    nextLevelExp: levelInfo.nextLevelExp,
    data: {
      playerRecord,
      ...balance,
      Level: levelInfo.level,
      Exp: levelInfo.exp,
      NextLevelExp: levelInfo.nextLevelExp,
      level: levelInfo.level,
      exp: levelInfo.exp,
      nextLevelExp: levelInfo.nextLevelExp,
      potsPerLevel: levelInfo.potsPerLevel
    }
  });
});

// Player Level endpoints: grants 5 Greedy Pots per level gained
router.all('/player/level', async (req, res) => {
  let playerDoc = null;
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    playerDoc = resolved.player || null;
  }
  const levelInfo = levelService.getNormalizedPlayerLevel(playerDoc);
  return res.status(200).json({
    status: 1,
    data: {
      ...levelInfo,
      lootBoxAmount: playerDoc?.inventory?.lootBoxAmount ?? 0,
      totalLevelUpPots: playerDoc?.totalLevelUpPots ?? 0
    }
  });
});

router.post('/player/level/add-exp', async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;
    const rawExp = Number((req.body && (req.body.exp ?? req.body.amount)) || 0);
    if (!Number.isFinite(rawExp) || rawExp <= 0) {
      return res.status(400).json({ status: 0, error: 'Positive exp amount is required.' });
    }
    const result = levelService.calculateLevelUp(player, rawExp);
    const updateQuery = { $set: { ...result.updateSet, lastOnline: new Date() } };
    if (Object.keys(result.updateInc).length > 0) updateQuery.$inc = result.updateInc;

    const updated = await Player.findOneAndUpdate(
      { steamId: player.steamId },
      updateQuery,
      { new: true }
    ).lean();

    return res.status(200).json({
      status: 1,
      message: result.levelsGained > 0
        ? `Level up! +${result.levelsGained} level(s), awarded ${result.potsAwarded} Greedy Pots.`
        : `Added ${result.expGained} EXP.`,
      data: {
        previousLevel: result.previousLevel,
        level: result.level,
        exp: result.exp,
        nextLevelExp: result.nextLevelExp,
        levelsGained: result.levelsGained,
        potsAwarded: result.potsAwarded,
        lootBoxAmount: updated?.inventory?.lootBoxAmount ?? 0
      }
    });
  } catch (err) {
    next(err);
  }
});

router.all('/player/gethan', async (req, res) => {
  let balance = currencyService.buildBalanceObject(null);
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      balance = currencyService.buildBalanceObject(resolved.player);
    }
  }
  return res.status(200).json({
    status: 1,
    ...balance,
    data: { ...balance }
  });
});

// ---------- STORE, GHOSTMARKET & PRODUCT LISTING (REAL TAG FILTER + SHORTCODE) ----------

function inferTagsForItem(itemId, category) {
  const id = String(itemId || '');
  const lower = id.toLowerCase();
  const cat = String(category || 'item').toLowerCase();
  const tags = new Set([cat]);

  const isHunter = lower.includes('hunter') || lower.includes('warden') || lower.includes('_hun_');
  const isSurvivor = lower.includes('survivor') || lower.includes('visitor') || lower.includes('_sur_');
  if (isHunter) {
    tags.add('hunter');
    tags.add('warden');
  }
  if (isSurvivor) {
    tags.add('survivor');
    tags.add('visitor');
  }

  if (cat === 'character') tags.add('character');
  if (cat === 'skin' || cat === 'costume') {
    tags.add('skin');
    tags.add('costume');
  }
  if (cat === 'effect') {
    tags.add('effect');
    tags.add('summon');
  }
  const isPerk = cat === 'perk_active' || cat === 'perk_passive' ||
    /^(pa|pp|ga_pa|ga_pp)_/i.test(id) || lower.includes('perk');
  if (isPerk) {
    tags.add('perk');
    if (cat === 'perk_active') tags.add('perkactive');
    if (cat === 'perk_passive') tags.add('perkpassive');
    if (isHunter) tags.add('perkhunter');
    if (isSurvivor) tags.add('perksurvivor');
  }
  if (cat === 'bundle') tags.add('bundle');

  // Combined tags requested by StoreManagerComponent (e.g. "characterhunter", "perkhunter")
  for (const base of [...tags]) {
    if (!['character', 'effect', 'perk', 'skin', 'costume', 'bundle'].includes(base)) continue;
    if (isHunter) tags.add(`${base}hunter`);
    if (isSurvivor) tags.add(`${base}survivor`);
  }
  return [...tags];
}

function getPriceForCategory(category) {
  switch (String(category || '').toLowerCase()) {
    case 'bundle':
    case 'bundles':
      return 3000;
    case 'character':
    case 'characters':
      return 2500;
    case 'skin':
    case 'skins':
    case 'costume':
    case 'costumes':
    case 'effect':
    case 'effects':
      return 2000;
    case 'head':
    case 'heads':
    case 'back':
    case 'backs':
    case 'pose':
    case 'poses':
    case 'ritual':
    case 'rituals':
    case 'cosmeticconsume':
      return 1800;
    default:
      return 1500;
  }
}

function buildVirtualGood(itemId, category) {
  const price = getPriceForCategory(category);
  return {
    shortCode: itemId,
    id: itemId,
    category,
    tags: inferTagsForItem(itemId, category),
    price,
    currencyCosts: { COIN: price, GEM: price, TOKEN: price },
    isFree: false,
    unlocked: true
  };
}

const _productCache = new Map();
let _productCatalogRef = null;

function getAllStoreProducts(filterTags = null) {
  const raw = inventoryService.loadCatalog();
  if (_productCatalogRef !== raw) {
    _productCache.clear();
    _productCatalogRef = raw;
  }
  const cacheKey = JSON.stringify(filterTags || []);
  if (_productCache.has(cacheKey)) return _productCache.get(cacheKey);

  let products = raw.map((i) => buildVirtualGood(i.itemId, i.category));

  if (Array.isArray(filterTags) && filterTags.length > 0) {
    const wanted = filterTags
      .flatMap((t) => String(t).toLowerCase().split(/[\s+,]+/))
      .filter((t) => t && t !== 'all');
    if (wanted.length > 0) {
      products = products.filter((p) => wanted.every((w) => p.tags.includes(w)));
    }
    const result = products.slice(0, 1000);
    if (_productCache.size > 64) _productCache.clear();
    _productCache.set(cacheKey, result);
    return result;
  }
  // When no tag filter is given, return representative items across every category
  // (instead of truncating alphabetically to only Back_* and Bundle_*).
  const byCat = new Map();
  for (const p of products) {
    if (!byCat.has(p.category)) byCat.set(p.category, []);
    const arr = byCat.get(p.category);
    if (p.category === 'character' || p.category === 'effect' || p.category === 'bundle' || arr.length < 40) {
      arr.push(p);
    }
  }
  const result = [];
  for (const arr of byCat.values()) {
    result.push(...arr);
  }
  if (_productCache.size > 64) _productCache.clear();
  _productCache.set(cacheKey, result);
  return result;
}

async function getBalanceForRequest(req) {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) return currencyService.buildBalanceObject(resolved.player);
  }
  return currencyService.buildBalanceObject(null);
}

// Full game store shelf builder: pulls ALL items across every category in Mirage's inventory-bundle.json
// with minimum price 1,500+ (cached & pre-serialized for low Render CPU/bandwidth usage).
let _storeShelvesCache = null;
let _storeListJsonCache = null;
let _productListingJsonCache = null;
function buildStoreShelves() {
  if (_storeShelvesCache) return _storeShelvesCache;
  const inv = inventoryAll.getInventoryAll();
  const nowIso = '2026-01-01T00:00:00+07:00';

  const makeListing = (shortCode, category, currencyType = 1, price = 1500, tags = []) => {
    const safePrice = Math.max(1500, Number(price) || 1500);
    return {
      _id: shortCode,
      title: shortCode,
      description: shortCode,
      shortCode,
      steamProductId: '',
      imageURL: '',
      tags: [category, ...tags],
      isActive: true,
      itemsInBundle: [{ amount: 1, shortCode }],
      maxQuantityPerUser: null,
      priceTags: [{ currencyType, price: safePrice }],
      discountPriceTags: [],
      listingPolicy: { type: 1, startAt: nowIso },
      discountPolicy: {},
      createdAt: nowIso,
      updatedAt: nowIso
    };
  };

  const makeShelf = (shortCode, title, storeType, listings) => ({
    _id: shortCode,
    title,
    shortCode,
    storeType,
    productListingOnShelf: listings.map((l) => l._id),
    storeOperateInfo: { type: 1, startAt: nowIso },
    createdAt: nowIso,
    updatedAt: nowIso,
    productListingOnShelfWithTitle: listings
  });

  const lootboxListings = [
    makeListing('Default_Gacha', 'gacha', 2, 1500, ['Gacha']),
    makeListing('Bullet_Gacha', 'gacha', 2, 1500, ['Gacha'])
  ];
  const featuredListings = [
    ...inv.bundles.map((id) => makeListing(id, 'bundle', 1, 3000, ['featured'])),
    ...inv.characters.map((id) => makeListing(id, 'character', 1, 2500, ['featured', id.startsWith('Hunter_') ? 'hunter' : 'survivor']))
  ];
  const directListings = [
    ...inv.characters.map((id) => makeListing(id, 'character', 1, 2500, [id.startsWith('Hunter_') ? 'hunter' : 'survivor'])),
    ...inv.skins.map((id) => makeListing(id, 'skin', 1, 2000)),
    ...inv.perks.map((id) => makeListing(id, 'perk', 1, 1500)),
    ...inv.effects.map((id) => makeListing(id, 'effect', 1, 2000, ['hunter'])),
    ...inv.poses.map((id) => makeListing(id, 'pose', 1, 1800)),
    ...inv.emotes.map((id) => makeListing(id, 'emote', 1, 1500)),
    ...inv.profiles.map((id) => makeListing(id, 'profile', 1, 1500)),
    ...inv.stickers.map((id) => makeListing(id, 'sticker', 1, 1500)),
    ...inv.rituals.map((id) => makeListing(id, 'ritual', 1, 1800)),
    ...inv.cosmeticconsume.map((id) => makeListing(id, 'cosmeticconsume', 1, 1800)),
    ...inv.items.map((id) => makeListing(id, 'item', 1, 1500))
  ];
  const amethystListings = inv.skins.map((id) => makeListing(id, 'skin', 2, 2000, ['amethyst']));
  const amuletListings = inv.costumes.map((id) => makeListing(id, 'costume', 3, 2000, ['amulet']));
  const webinfluListings = [
    ...inv.heads.map((id) => makeListing(id, 'head', 1, 1800, ['webinflu'])),
    ...inv.backs.map((id) => makeListing(id, 'back', 1, 1800, ['webinflu']))
  ];

  _storeShelvesCache = [
    makeShelf('recommend_store', 'Featured Store', 1, featuredListings),
    makeShelf('direct_sale_store', 'Direct Sale Store', 2, directListings),
    makeShelf('amethys_store', 'Amethyst Store', 4, amethystListings),
    makeShelf('lootbox_store', 'Lootbox Store', 8, lootboxListings),
    makeShelf('amulet_store', 'Amulet Store', 9, amuletListings),
    makeShelf('webinflu_store', 'Web Influencer Store', 10, webinfluListings)
  ];

  _storeListJsonCache = JSON.stringify({
    status: true,
    data: {
      next: {},
      previous: {},
      store: _storeShelvesCache
    }
  });

  const productListing = {};
  for (const shelf of _storeShelvesCache) {
    for (const item of shelf.productListingOnShelfWithTitle) {
      productListing[item._id] = item;
    }
  }
  _productListingJsonCache = JSON.stringify({
    status: true,
    data: {
      next: {},
      previous: {},
      totalDocument: Object.keys(productListing).length,
      productListing
    }
  });

  return _storeShelvesCache;
}

router.all('/store/list', async (req, res) => {
  buildStoreShelves();
  return sendCachedJson(req, res, _storeListJsonCache, 300);
});

router.all('/productlisting/list', async (req, res) => {
  buildStoreShelves();
  return sendCachedJson(req, res, _productListingJsonCache, 300);
});

router.all('/store/ghostmarket/list', async (_req, res) => {
  const store = buildStoreShelves();
  const products = getAllStoreProducts(['skin']).slice(0, 12);
  return res.json({
    status: 1,
    error: null,
    expireAt: '2030-01-01T00:00:00.000Z',
    data: {
      expireAt: '2030-01-01T00:00:00.000Z',
      next: {},
      previous: {},
      store,
      products
    }
  });
});

// REAL tag filtering! The game sends { tags: ["character", "hunter"] }, { tags: ["effect", "hunter"] },
// or { tags: ["perkhunter"] } — combined role/category tags are supported by inferTagsForItem.
router.all('/store/productlisting/list/tag', async (req, res) => {
  const tags = (req.body && Array.isArray(req.body.tags)) ? req.body.tags : [];
  const filtered = getAllStoreProducts(tags);
  const balance = await getBalanceForRequest(req);
  return res.json({
    status: 1,
    error: null,
    unlockAll: true,
    price: 0,
    ...balance,
    tags,
    products: filtered,
    list: filtered,
    virtualGoods: filtered,
    data: filtered
  });
});

router.all('/store/buy', (req, res) => {
  const { itemId, productId } = req.body || {};
  return res.json({
    status: 1,
    message: 'Purchased for free.',
    data: { itemId: itemId || productId || 'unknown', pricePaid: 0, unlocked: true }
  });
});

// Lookup a single product listing by ID (used by Greedy Pot & Store purchase confirmation)
router.all('/store/productlisting/list/id', (req, res) => {
  const id = String((req.body && (req.body._id || req.body.id || req.body.productListingId)) || '');
  const shelves = buildStoreShelves();
  let found = null;
  for (const shelf of shelves) {
    found = shelf.productListingOnShelfWithTitle.find((p) => p._id === id || p.shortCode === id);
    if (found) break;
  }
  if (!found && id) {
    const nowIso = '2026-01-01T00:00:00+07:00';
    found = {
      _id: id,
      title: id,
      description: id,
      shortCode: id,
      steamProductId: '',
      imageURL: '',
      tags: ['item'],
      isActive: true,
      itemsInBundle: [{ amount: 1, shortCode: id }],
      maxQuantityPerUser: null,
      priceTags: [{ currencyType: 1, price: 0 }],
      discountPriceTags: [],
      listingPolicy: { type: 1, startAt: nowIso },
      discountPolicy: {},
      createdAt: nowIso,
      updatedAt: nowIso
    };
  }
  return res.json({
    status: true,
    error: null,
    data: found ? { productListing: found, ...found } : null
  });
});

// Store purchase endpoints (POST /live/store/purchase/init, /qty, /confirm)
// Matches the exact { data: { currentCurrency, purchasing, purchasingLog, itemAddResult }, status: 200 } shape
// expected by the game client's purchase handler.
async function handleStorePurchase(req, res) {
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const productListingId = String(body.productListingId || body.productId || body.itemId || 'unknown');
  const selectedPriceTagIndex = Number(body.selectedPriceTagIndex || 0);
  const qty = Math.min(Math.max(Number(body.qty || body.quantity || 1), 1), 999);
  const nowIso = new Date().toISOString();
  const txId = `mirage_tx_${Date.now()}`;

  // Look up product listing from Mirage's own store shelves
  const shelves = buildStoreShelves();
  let listing = null;
  for (const shelf of shelves) {
    listing = shelf.productListingOnShelfWithTitle.find((p) => p._id === productListingId || p.shortCode === productListingId);
    if (listing) break;
  }
  const priceTag = (listing && Array.isArray(listing.priceTags) && listing.priceTags[selectedPriceTagIndex]) || { currencyType: 1, price: 0 };
  const currencyType = Number(priceTag.currencyType || 1);
  const unitPrice = Number(priceTag.price || 0);
  const totalPrice = unitPrice * qty;
  const currencyField = currencyType === 2 ? 'amethyst' : (currencyType === 3 ? 'amulet' : 'coin');

  let playerDoc = null;
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      playerDoc = resolved.player;
      const currentBal = Number(playerDoc[currencyField] ?? 5000);
      const nextBal = Math.max(currentBal - totalPrice, 0);
      const incFields = {};
      if (productListingId === 'Default_Gacha') incFields['inventory.lootBoxAmount'] = qty;
      if (productListingId === 'Bullet_Gacha') incFields['inventory.bulletAmount'] = qty;

      const updateOps = { $set: { [currencyField]: nextBal, lastOnline: new Date() } };
      if (Object.keys(incFields).length > 0) updateOps.$inc = incFields;

      playerDoc = await Player.findOneAndUpdate(
        { steamId: playerDoc.steamId },
        updateOps,
        { new: true }
      ).lean();
    }
  }

  const currentCurrency = {
    coin: playerDoc ? (playerDoc.coin ?? 5000) : 5000,
    amethyst: playerDoc ? (playerDoc.amethyst ?? 5000) : 5000,
    amulet: playerDoc ? (playerDoc.amulet ?? 5000) : 5000
  };
  const userId = playerDoc ? (playerDoc.playerId || playerDoc.steamId) : 'guest';
  const displayName = playerDoc ? (playerDoc.displayName || playerDoc.username || userId) : 'Player';
  const itemsInBundle = [{ amount: qty, shortCode: productListingId }];

  return res.status(200).json({
    status: 200,
    mime: 'application/json',
    data: {
      currentCurrency,
      purchasing: {
        _id: txId,
        orderId: txId,
        userId,
        displayName,
        type_currency: currencyField,
        balance: currentCurrency[currencyField],
        status: 1,
        purchasingToken: '',
        productListingId,
        redeemCode: null,
        purchasedBundleInfos: {
          title: listing ? listing.title : productListingId,
          descript: listing ? listing.description : productListingId,
          shortCode: productListingId,
          itemsInBundle,
          currency_type: currencyType,
          price: totalPrice,
          quantity: qty
        },
        selectedPriceTagIndex,
        platformSpecificInfo: { country: 'TH', currency: 'THB' },
        isDiscount: false,
        remark: 'from finalize purchasing',
        updatedAt: nowIso,
        createdAt: nowIso,
        completedAt: nowIso
      },
      purchasingLog: {
        _id: txId,
        userId,
        status: 1,
        purchasingId: txId,
        purchasingToken: txId,
        productListingId,
        remark: 'from finalize purchasing',
        compensationInfo: {},
        logRefs: {
          itemAdd: [
            {
              playerId: userId,
              itemChanges: { [productListingId]: qty },
              remark: 'from purchasing',
              timeStamp: nowIso,
              _id: txId
            }
          ]
        },
        createdAt: nowIso
      },
      itemAddResult: {
        [productListingId]: qty
      }
    }
  });
}
router.all('/store/purchase/init', handleStorePurchase);
router.all('/store/purchase/init/qty', handleStorePurchase);
router.all('/store/purchase/confirm', handleStorePurchase);

// ---------- WIDGET / STORE BANNER / WEB INFLUENCER ----------

router.all('/lootboxgo/api/banner', (req, res) => {
  const id = (req.query && req.query.id) || 'greedy';
  const banners = readStaticJson('gacha/banners.json', []);
  return res.json({
    status: 1,
    error: null,
    id,
    banners,
    banner: { id, url: `/static/images/mainmenu_banner.png`, isFree: true },
    data: banners
  });
});

router.all(['/webinflu/user/get', '/webinflu/get', '/webinflu/list'], async (req, res) => {
  const balance = await getBalanceForRequest(req);
  return res.json({
    status: 1,
    error: null,
    ...balance,
    user: { ...balance, unlockAll: true },
    products: getAllStoreProducts(),
    data: { ...balance, unlockAll: true }
  });
});

router.all(['/store/amulet/list', '/store/amulet/get', '/store/game/get'], async (req, res) => {
  const products = getAllStoreProducts();
  const balance = await getBalanceForRequest(req);
  return res.json({
    status: 1,
    error: null,
    ...balance,
    store: products,
    products,
    virtualGoods: products,
    data: products
  });
});

// ---------- GACHA & TREASURE / GREEDY POT (FREE) ----------

router.all('/gacha/static/api/banner', (_req, res) => {
  const banners = readStaticJson('gacha/banners.json', []);
  return res.json({ status: 1, data: banners });
});

// POST /live/player/inventory/addItem
router.post('/player/inventory/addItem', async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const { category = 'items', itemId, quantity = 1 } = req.body || {};
    if (!itemId) {
      return res.status(400).json({ status: 0, error: 'itemId is required' });
    }
    const safeQty = Math.max(Number(quantity) || 1, 1);
    const field = `inventory.${String(category)}.${String(itemId)}`;
    await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $inc: { [field]: safeQty }, $set: { lastOnline: new Date() } }
    );
    return res.json({ status: 1, error: null, data: { category, itemId, added: safeQty } });
  } catch (err) {
    next(err);
  }
});

// POST /live/player/inventory/removeItem
router.post('/player/inventory/removeItem', async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const { category = 'items', itemId, quantity = 1 } = req.body || {};
    if (!itemId) {
      return res.status(400).json({ status: 0, error: 'itemId is required' });
    }
    const safeQty = Math.max(Number(quantity) || 1, 1);
    const field = `inventory.${String(category)}.${String(itemId)}`;
    await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $inc: { [field]: -safeQty }, $set: { lastOnline: new Date() } }
    );
    return res.json({ status: 1, error: null, data: { category, itemId, removed: safeQty } });
  } catch (err) {
    next(err);
  }
});

// POST /live/player/getban
router.all('/player/getban', async (req, res) => {
  const fallbackBan = {
    isBanned: false,
    reason: '',
    until: null,
    penaltyLevel: 0,
    warnings: 0,
    history: []
  };
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player && resolved.player.banStatus) {
      return res.json({ status: 1, error: null, data: resolved.player.banStatus });
    }
  }
  return res.json({ status: 1, error: null, data: fallbackBan });
});

// ---------- GREEDY POT: PITY (GUARANTEE), POINTS/PROGRESS, & DROP-RATE PERCENTAGES ----------
const POT_MAX_PITY = 50;
const POT_MAX_POINTS = 100;
const POT_RATES = {
  common: 70,     // rarity 1
  uncommon: 20,   // rarity 2
  rare: 7,        // rarity 3
  epic: 2,        // rarity 4
  legendary: 1    // rarity 5
};

function rollRarityByPercent() {
  const r = Math.random() * 100;
  if (r < POT_RATES.common) return '1';
  if (r < POT_RATES.common + POT_RATES.uncommon) return '2';
  if (r < POT_RATES.common + POT_RATES.uncommon + POT_RATES.rare) return '3';
  if (r < POT_RATES.common + POT_RATES.uncommon + POT_RATES.rare + POT_RATES.epic) return '4';
  return '5';
}

router.all(['/lootboxgo/api/stat', '/lootboxgo/api/get', '/lootboxgo/api/list'], async (req, res) => {
  const shortCode = String((req.query && req.query.loot_box_short_code) || 'Default_Gacha');
  let stat = { totalOpen: 0, pity: 0, points: 0 };
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player && resolved.player.gachaState && resolved.player.gachaState[shortCode]) {
      const s = resolved.player.gachaState[shortCode];
      stat = {
        totalOpen: Number(s.totalOpen || 0),
        pity: Number(s.pity || 0),
        points: Number(s.points || 0)
      };
    }
  }
  return res.json({
    status: 1,
    error: null,
    loot_box_short_code: shortCode,
    data: {
      loot_box_short_code: shortCode,
      total_open: stat.totalOpen,
      pity: stat.pity,
      max_pity: POT_MAX_PITY,
      guarantee_remaining: Math.max(POT_MAX_PITY - stat.pity, 0),
      points: stat.points,
      max_points: POT_MAX_POINTS,
      rates: POT_RATES
    }
  });
});

// GET /live/lootboxgo/api/items?loot_box_short_code=Default_Gacha|Bullet_Gacha
// Uses the exact { status: "success", data: { items: [{ short_code, name, type, rarity, amount, duplicate_exchange }] } }
// schema expected by the Greedy Pot rates modal (COMMON 70% / UNCOMMON 20% / RARE 7% / EPIC 2% / LEGENDARY 1%).
router.get('/lootboxgo/api/items', (req, res) => {
  const shortCode = String((req.query && req.query.loot_box_short_code) || 'Default_Gacha');
  const inv = inventoryAll.getInventoryAll();
  const makeEntry = (id, type, rarity) => ({
    short_code: id,
    name: id,
    type,
    rarity,
    amount: 1,
    duplicate_exchange: {
      enable: true,
      short_code: 'coin',
      amount: Number(rarity) * 100,
      type: 'currency'
    }
  });
  const items = [
    ...inv.heads.slice(0, 15).map((id) => makeEntry(id, 'head', '1')),
    ...inv.backs.slice(0, 15).map((id) => makeEntry(id, 'back', '2')),
    ...inv.skins.slice(0, 20).map((id) => makeEntry(id, 'skin', '3')),
    ...inv.costumes.slice(0, 15).map((id) => makeEntry(id, 'costume', '4')),
    ...inv.characters.slice(0, 10).map((id) => makeEntry(id, 'character', '5'))
  ];
  return res.json({
    status: 'success',
    loot_box_short_code: shortCode,
    rates: POT_RATES,
    data: {
      items
    }
  });
});

// POST /live/lootboxgo/api/open (pity guarantee + points accumulation + weighted drop rates)
router.post('/lootboxgo/api/open', async (req, res) => {
  const shortCode = String((req.body && req.body.loot_box_short_code) || 'Default_Gacha');
  const amount = Math.min(Math.max(Number((req.body && (req.body.amount || req.body.count)) || 1), 1), 100);
  const inv = inventoryAll.getInventoryAll();
  const pool = [
    ...inv.skins.map((id) => ({ id, type: 'skin' })),
    ...inv.costumes.map((id) => ({ id, type: 'costume' })),
    ...inv.heads.map((id) => ({ id, type: 'head' })),
    ...inv.backs.map((id) => ({ id, type: 'back' })),
    ...inv.characters.map((id) => ({ id, type: 'character' }))
  ];

  let prevPity = 0;
  let prevTotal = 0;
  let prevPoints = 0;
  let playerDoc = null;
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      playerDoc = resolved.player;
      const cur = (playerDoc.gachaState && playerDoc.gachaState[shortCode]) || {};
      prevPity = Number(cur.pity || 0);
      prevTotal = Number(cur.totalOpen || 0);
      prevPoints = Number(cur.points || 0);
    }
  }

  let pity = prevPity;
  let totalOpen = prevTotal;
  let points = prevPoints;
  const lootdrops = [];
  for (let i = 0; i < amount && pool.length > 0; i++) {
    pity += 1;
    totalOpen += 1;
    points += 1;

    let rarity = rollRarityByPercent();
    if (pity >= POT_MAX_PITY) {
      rarity = '5'; // Guaranteed Legendary!
      pity = 0;
    } else if (rarity === '5') {
      pity = 0;
    }

    const picked = pool[Math.floor(Math.random() * pool.length)];
    lootdrops.push({
      short_code: picked.id,
      name: picked.id,
      type: picked.type,
      rarity,
      amount: 1,
      duplicate_exchange: {
        enable: true,
        short_code: 'coin',
        amount: Number(rarity) * 100,
        type: 'currency'
      },
      is_dup: false
    });
  }

  if (playerDoc) {
    await Player.updateOne(
      { steamId: playerDoc.steamId },
      {
        $set: {
          [`gachaState.${shortCode}`]: { totalOpen, pity, points },
          lastOnline: new Date()
        }
      }
    ).catch(() => {});
  }

  return res.status(200).json({
    status: 'success',
    data: {
      loot_box_type_str: shortCode,
      loot_box_amount: amount,
      pity,
      max_pity: POT_MAX_PITY,
      guarantee_remaining: Math.max(POT_MAX_PITY - pity, 0),
      points,
      max_points: POT_MAX_POINTS,
      total_open: totalOpen,
      rates: POT_RATES,
      lootdrops
    }
  });
});

router.all('/gacha/roll', (req, res) => {
  const count = Math.min(Math.max(Number((req.body && req.body.count) || 1), 1), 10);
  const pool = inventoryService.loadCatalog();
  const rewards = [];
  for (let i = 0; i < count; i++) {
    if (pool.length === 0) break;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    rewards.push({ id: picked.itemId, category: picked.category, cost: 0, unlocked: true });
  }
  return res.json({ status: 1, cost: 0, data: rewards });
});

// ---------- MOON RITUAL / TREASURE EVENT (MATCHES Widget_TreasureEventPanel.uexp) ----------
const TREASURE_EVENT_END_AT = '2030-01-01T00:00:00.000Z';
const TREASURE_QUESTS = [
  {
    quest_id: 'moon_ritual_q1',
    name: 'Lost Soul Ritual I',
    target: 1,
    rewards: [{ short_code: 'coin', amount: 500 }]
  },
  {
    quest_id: 'moon_ritual_q2',
    name: 'Lost Soul Ritual II',
    target: 5,
    rewards: [{ short_code: 'amethyst', amount: 500 }]
  }
];

function buildTreasureQuests(player) {
  const claimedSet = new Set(Array.isArray(player?.claimedTreasureQuestIds) ? player.claimedTreasureQuestIds : []);
  const gs = player && player.gachaState && typeof player.gachaState === 'object' ? player.gachaState : {};
  const totalOpens = Number((gs.Default_Gacha && gs.Default_Gacha.totalOpens) || 0) +
    Number((gs.Bullet_Gacha && gs.Bullet_Gacha.totalOpens) || 0);
  return TREASURE_QUESTS.map((q) => {
    const isClaimed = claimedSet.has(q.quest_id);
    const current_progress = Math.min(q.target, Math.max(q.target, totalOpens));
    return {
      quest_id: q.quest_id,
      name: q.name,
      current_progress,
      target: q.target,
      claim_status: isClaimed ? 'claimed' : 'unclaimed',
      rewards: q.rewards
    };
  });
}

router.all('/treasure/api/progress/get', async (req, res) => {
  let player = null;
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    player = resolved.player || null;
  }
  const quests = buildTreasureQuests(player);
  return res.json({
    status: 'success',
    data: {
      end_at: TREASURE_EVENT_END_AT,
      quests
    }
  });
});

router.all(['/treasure/api/progress/claim', '/treasure/api/claim'], async (req, res) => {
  const player = await getPlayerFromRequest(req, res);
  if (!player) return;

  const body = req.body || {};
  const questId = String(body.quest_id || body.questId || req.query?.quest_id || '').trim();
  const quest = TREASURE_QUESTS.find((q) => q.quest_id === questId) || TREASURE_QUESTS[0];
  const claimedSet = new Set(Array.isArray(player.claimedTreasureQuestIds) ? player.claimedTreasureQuestIds : []);

  let finalPlayer = player;
  if (!claimedSet.has(quest.quest_id)) {
    const inc = {};
    for (const r of quest.rewards) {
      const code = String(r.short_code || '').toLowerCase();
      if (code === 'coin') inc.coin = (inc.coin || 0) + r.amount;
      else if (code === 'amulet' || code === 'token') inc.amulet = (inc.amulet || 0) + r.amount;
      else if (code === 'amethyst' || code === 'gem') inc.amethyst = (inc.amethyst || 0) + r.amount;
    }
    const update = {
      $addToSet: { claimedTreasureQuestIds: quest.quest_id },
      $set: { lastOnline: new Date() }
    };
    if (Object.keys(inc).length > 0) update.$inc = inc;
    finalPlayer = (await Player.findOneAndUpdate({ steamId: player.steamId }, update, { new: true }).lean()) || player;
  }

  return res.json({
    status: 'success',
    data: {
      end_at: TREASURE_EVENT_END_AT,
      quest_id: quest.quest_id,
      rewards: quest.rewards,
      quests: buildTreasureQuests(finalPlayer),
      ...currencyService.buildBalanceObject(finalPlayer)
    }
  });
});

// ---------- MATCHMAKING (4v1 & 4v4) ----------

router.post('/matchmaking/queue', async (req, res, next) => {
  try {
    const body = req.body || {};
    const playerId = body.playerId || req.header('x-steam-id') || 'unknown';
    const result = await matchmakingService.joinQueue({
      playerId,
      username: body.username || '',
      role: body.role || 'survivor',
      mode: body.mode || 'quickplay',
      region: body.region || 'Asia'
    });
    return res.status(result.match ? 200 : 202).json({ status: 1, data: result });
  } catch (err) {
    next(err);
  }
});

router.post('/matchmaking/4v4/queue', async (req, res, next) => {
  try {
    const body = req.body || {};
    const playerId = body.playerId || req.header('x-steam-id') || 'unknown';
    const result = await matchmakingService.joinQueue({
      playerId,
      username: body.username || '',
      role: body.role || 'team_a',
      mode: '4v4',
      region: body.region || 'Asia'
    });
    return res.status(result.match ? 200 : 202).json({ status: 1, data: result });
  } catch (err) {
    next(err);
  }
});

router.get('/matchmaking/status/:ticketId', async (req, res, next) => {
  try {
    const result = await matchmakingService.getTicketStatus(req.params.ticketId);
    if (!result) return res.status(404).json({ status: 0, error: 'ticket_not_found' });
    return res.json({ status: 1, data: result });
  } catch (err) {
    next(err);
  }
});

router.delete('/matchmaking/cancel/:ticketId', async (req, res, next) => {
  try {
    const result = await matchmakingService.cancelQueue(req.params.ticketId);
    if (!result) return res.status(404).json({ status: 0, error: 'ticket_not_found' });
    return res.json({ status: 1, data: result });
  } catch (err) {
    next(err);
  }
});

router.all('/matchmaking/maps', (_req, res) => res.json({ status: 1, data: matchmakingService.getMaps() }));
router.all('/matchmaking/regions', (_req, res) => res.json({ status: 1, data: matchmakingService.getRegions() }));

// ---------- GAMEPLAY, IMMORTAL, BONUS, MAILBOX ----------

router.all('/player/gameplay/endgameresult', async (req, res, next) => {
  try {
    let levelUpInfo = null;
    if (getDBStatus().connected) {
      const resolved = await resolvePlayerByToken(req);
      if (resolved.player) {
        const body = req.body && typeof req.body === 'object' ? req.body : {};
        const cleaned = { ...body };
        delete cleaned.session_token;
        delete cleaned.sessionToken;
        delete cleaned.token;

        const existingRecord = resolved.player.playerRecord && typeof resolved.player.playerRecord === 'object'
          ? resolved.player.playerRecord
          : {};
        const extraUpdate = saveDataService.extractSaveUpdate(cleaned, resolved.player);

        // Award match EXP and grant 5 Greedy Pots per level gained
        const rawMatchExp = Number(cleaned.expGained ?? cleaned.matchExp ?? cleaned.exp ?? levelService.DEFAULT_MATCH_EXP);
        const matchExp = Number.isFinite(rawMatchExp) && rawMatchExp > 0 ? Math.min(rawMatchExp, 5000) : levelService.DEFAULT_MATCH_EXP;
        const lvResult = levelService.calculateLevelUp(resolved.player, matchExp);
        levelUpInfo = {
          previousLevel: lvResult.previousLevel,
          level: lvResult.level,
          exp: lvResult.exp,
          nextLevelExp: lvResult.nextLevelExp,
          levelsGained: lvResult.levelsGained,
          potsAwarded: lvResult.potsAwarded
        };

        const updateQuery = {
          $set: {
            ...extraUpdate,
            ...lvResult.updateSet,
            playerRecord: { ...existingRecord, lastMatch: cleaned, lastMatchAt: new Date() },
            lastOnline: new Date()
          }
        };
        if (Object.keys(lvResult.updateInc).length > 0) {
          updateQuery.$inc = lvResult.updateInc;
        }

        await Player.findOneAndUpdate({ steamId: resolved.player.steamId }, updateQuery);
      }
    }
    return res.json({ status: 1, error: null, message: 'result saved', levelUp: levelUpInfo });
  } catch (err) {
    next(err);
  }
});

router.all('/player/gameplay/callback', (_req, res) => res.json({ status: 1 }));
router.all('/player/gameplay/endgamestatus', (_req, res) => res.json({ status: 1, ended: true }));
router.all('/immortal/player/get', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      return res.json({ status: 1, data: resolved.player.immortalData || [] });
    }
  }
  return res.json({ status: 1, data: [] });
});
router.all('/immortal/player/getmatch', (_req, res) => res.json({ status: 1, data: null }));
router.all('/immortal/player/update', (_req, res) => res.json({ status: 1, error: null, message: 'updated' }));
router.all('/immortal/get', (_req, res) => res.json({ status: 1, data: {} }));
router.all('/bonus/api/get_bonus_data', (_req, res) => res.json({ status: 1, data: {} }));

// ---------- IN-GAME SCROLLING BROADCAST (Ingame_Broadcast.uexp) ----------
// Endpoint discovered from Mirage storage:
//   GET /live/notification/api/messages?lang=en|th|zh|id|kr
//   GET /preview/notification/api/messages?lang=en|th|zh|id|kr
// Reads `id` and `text` from JSON (HTTP 200), or hides banner on HTTP 204.
// Edit `serverinfo.AnnouncementOnline` (and `AnnouncementVersion`) in MongoDB to update live.
router.all('/notification/api/messages', async (req, res) => {
  const lang = String((req.query && req.query.lang) || (req.body && req.body.lang) || 'en').toLowerCase();
  let text = 'ยินดีต้อนรับเข้าสู่Mirage! หากพบเจอปัญหาอะไรสามารถแจ้งได้ในดิสคอส! Welcome to Mirage! If you run into any issues, feel free to let us know on Discord!';
  let version = '1.0.1';

  const doc = await getCachedServerInfoDoc();
  if (doc) {
    if (doc.AnnouncementOnline !== undefined) {
      text = String(doc.AnnouncementOnline || '').trim();
    }
    if (doc.AnnouncementVersion) {
      version = String(doc.AnnouncementVersion);
    }
  }

  if (!text) {
    res.setHeader('Cache-Control', 'public, max-age=30');
    return res.status(204).end();
  }

  const id = `mirage_broadcast_${version}_${lang}`;
  return sendCachedJson(req, res, JSON.stringify({ id, text }), 30);
});
// ---------- MAILBOX (MATCHES HSHO Widget_Mailbox_Object / Widget_Mailbox_Popup / E_MaiBox_PayloadType) ----------
const WELCOME_MAIL_ID = 'mirage_welcome_5000_v1';

const MAIL_CATALOG = [
  {
    _id: WELCOME_MAIL_ID,
    type: 'getItem',
    updatedAt: '2026-12-26T00:00:00.000Z',
    createdAt: '2026-12-26T00:00:00.000Z',
    expiredAt: '2030-01-01T00:00:00.000Z',
    message: [
      {
        lang: 'en',
        title: 'Welcome Gift - HSHO:Mirage',
        description: 'Thank you for playing HSHO:Mirage! Claim 5,000 Coin, 5,000 Amulet, and 5,000 Amethyst.'
      },
      {
        lang: 'th',
        title: 'ของขวัญต้อนรับ - HSHO:Mirage',
        description: 'ขอบคุณที่เล่น HSHO:Mirage! กดรับ 5,000 Coin, 5,000 Amulet และ 5,000 Amethyst ได้เลย'
      }
    ],
    items: [
      { itemCode: 'coin', amount: 5000 },
      { itemCode: 'amulet', amount: 5000 },
      { itemCode: 'amethyst', amount: 5000 }
    ]
  }
];

function getMailStateSets(player) {
  return {
    claimed: new Set(Array.isArray(player?.claimedMailIds) ? player.claimedMailIds : []),
    read: new Set(Array.isArray(player?.readMailIds) ? player.readMailIds : []),
    deleted: new Set(Array.isArray(player?.deletedMailIds) ? player.deletedMailIds : [])
  };
}

function buildMailboxItems(player) {
  const { claimed, read, deleted } = getMailStateSets(player);
  const playerId = String(player?.steamId || player?.playerId || '');
  return MAIL_CATALOG
    .filter((mail) => !deleted.has(mail._id))
    .map((mail) => {
      const isClaim = claimed.has(mail._id);
      const isRead = read.has(mail._id) || isClaim;
      const items = mail.items.map((it) => ({
        itemCode: it.itemCode,
        amount: it.amount
      }));
      return {
        _id: mail._id,
        playerId,
        type: mail.type,
        isRead,
        isClaim,
        updatedAt: mail.updatedAt,
        message: mail.message,
        payload: {
          message: mail.message[0]?.description || '',
          items
        },
        getItem: {
          isClaim,
          payload: {
            items
          }
        }
      };
    });
}

function getMailIdFromRequest(req) {
  const body = req.body || {};
  const query = req.query || {};
  return String(
    body.mailId || body.mail_id || body.id || body._id ||
    query.mailId || query.mail_id || query.id || query._id || ''
  ).trim();
}

function computeMailRewardInc(mails) {
  const inc = {};
  const rewards = [];
  for (const mail of mails) {
    for (const it of mail.items) {
      const code = String(it.itemCode || '').toLowerCase();
      const amount = Math.max(0, Number(it.amount) || 0);
      if (amount <= 0) continue;
      if (code === 'coin' || code === 'bullet' || code === 'soul' || code === 'blood') {
        inc.coin = (inc.coin || 0) + amount;
      } else if (code === 'amulet' || code === 'token') {
        inc.amulet = (inc.amulet || 0) + amount;
      } else if (code === 'amethyst' || code === 'gem') {
        inc.amethyst = (inc.amethyst || 0) + amount;
      } else if (code === 'lootbox' || code === 'pot') {
        inc.lootBoxAmount = (inc.lootBoxAmount || 0) + amount;
      } else if (code === 'bulletamount') {
        inc.bulletAmount = (inc.bulletAmount || 0) + amount;
      }
      rewards.push({ itemCode: it.itemCode, amount });
    }
  }
  return { inc, rewards };
}

function buildMailboxResponse(player, extra = {}) {
  const mailbox = buildMailboxItems(player);
  const balance = player ? currencyService.buildBalanceObject(player) : {};
  return {
    status: 1,
    error: null,
    ...extra,
    ...balance,
    data: {
      player: {
        mailbox
      },
      mailbox,
      ...(extra.data || {})
    },
    notify: {
      data: mailbox
    }
  };
}

router.all(['/mailbox/get', '/mailbox/list'], async (req, res) => {
  let player = null;
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    player = resolved.player || null;
  }
  return res.json(buildMailboxResponse(player));
});

router.all('/mailbox/read', async (req, res) => {
  const player = await getPlayerFromRequest(req, res);
  if (!player) return;

  const { deleted } = getMailStateSets(player);
  const body = req.body || {};
  const readType = body.readType ?? body.type ?? req.query?.readType ?? req.query?.type;
  const targetId = getMailIdFromRequest(req);

  const isAll =
    readType === 0 || readType === '0' || String(readType).toLowerCase() === 'all' || !targetId;

  const idsToRead = isAll
    ? MAIL_CATALOG.filter((m) => !deleted.has(m._id)).map((m) => m._id)
    : MAIL_CATALOG.filter((m) => m._id === targetId && !deleted.has(m._id)).map((m) => m._id);

  let updated = player;
  if (idsToRead.length > 0) {
    updated = await Player.findOneAndUpdate(
      { steamId: player.steamId },
      {
        $addToSet: { readMailIds: { $each: idsToRead } },
        $set: { lastOnline: new Date() }
      },
      { new: true }
    ).lean();
  }

  return res.json(buildMailboxResponse(updated || player));
});

async function handleMailboxClaim(req, res, claimAll = false) {
  const player = await getPlayerFromRequest(req, res);
  if (!player) return;

  const { claimed, deleted } = getMailStateSets(player);
  const targetId = claimAll ? '' : getMailIdFromRequest(req);

  const candidates = MAIL_CATALOG.filter((m) => {
    if (deleted.has(m._id) || claimed.has(m._id)) return false;
    if (targetId && m._id !== targetId) return false;
    return true;
  });

  if (candidates.length === 0) {
    return res.json(buildMailboxResponse(player, {
      message: 'No unclaimed rewards.',
      data: { claimed: true, rewards: [] }
    }));
  }

  const idsToClaim = candidates.map((m) => m._id);
  const { inc, rewards } = computeMailRewardInc(candidates);
  const update = {
    $addToSet: {
      claimedMailIds: { $each: idsToClaim },
      readMailIds: { $each: idsToClaim }
    },
    $set: { lastOnline: new Date() }
  };
  if (Object.keys(inc).length > 0) {
    update.$inc = inc;
  }

  const updated = await Player.findOneAndUpdate(
    { steamId: player.steamId },
    update,
    { new: true }
  ).lean();

  const finalPlayer = updated || player;
  return res.json(buildMailboxResponse(finalPlayer, {
    message: 'Rewards claimed.',
    rewards,
    data: { claimed: true, claimedIds: idsToClaim, rewards }
  }));
}

router.all('/mailbox/claim', (req, res) => handleMailboxClaim(req, res, false));
router.all('/mailbox/claimall', (req, res) => handleMailboxClaim(req, res, true));

router.all('/mailbox/delete', async (req, res) => {
  const player = await getPlayerFromRequest(req, res);
  if (!player) return;

  const { claimed, read, deleted } = getMailStateSets(player);
  const body = req.body || {};
  const deleteTypeRaw = body.deleteType ?? body.type ?? req.query?.deleteType ?? req.query?.type;
  const deleteType = String(deleteTypeRaw ?? '').toLowerCase();
  const targetId = getMailIdFromRequest(req);

  // E_MailBox_DeleteType: 0=All, 1=ID, 2=Readed, 3=UnReaded, 4=Claimed, 5=UnClaimed
  const idsToDelete = MAIL_CATALOG
    .filter((m) => !deleted.has(m._id))
    .filter((m) => {
      const isClaim = claimed.has(m._id);
      const isRead = read.has(m._id) || isClaim;
      if (deleteType === '0' || deleteType === 'all') return true;
      if (deleteType === '1' || deleteType === 'id') return m._id === targetId;
      if (deleteType === '2' || deleteType === 'readed' || deleteType === 'read') return isRead;
      if (deleteType === '3' || deleteType === 'unreaded' || deleteType === 'unread') return !isRead;
      if (deleteType === '4' || deleteType === 'claimed') return isClaim;
      if (deleteType === '5' || deleteType === 'unclaimed') return !isClaim;
      if (targetId) return m._id === targetId;
      return isRead;
    })
    .map((m) => m._id);

  let updated = player;
  if (idsToDelete.length > 0) {
    updated = await Player.findOneAndUpdate(
      { steamId: player.steamId },
      {
        $addToSet: { deletedMailIds: { $each: idsToDelete } },
        $set: { lastOnline: new Date() }
      },
      { new: true }
    ).lean();
  }

  return res.json(buildMailboxResponse(updated || player, { deletedIds: idsToDelete }));
});

// Extended HSHO subsystem routes
router.use(liveExtendedRoutes);

// Log any remaining unknown /live routes
router.use((req, res) => {
  console.warn(`[LIVE 404] ${req.method} /live${req.url}`);
  return res.status(404).json({ status: 0, error: 'live_route_not_found', path: `/live${req.url}` });
});

module.exports = router;
