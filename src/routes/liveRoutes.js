const express = require('express');
const fs = require('fs');
const path = require('path');
const Player = require('../models/Player');
const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');
const authService = require('../services/authService');
const inventoryService = require('../services/inventoryService');
const matchmakingService = require('../services/matchmakingService');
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
      IsDevOnline: false
    };
  }
  return {
    correctversion: doc.correctversion ?? true,
    serverVersion: doc.serverVersion || doc.version || '1.0.6.0',
    ServerDevVersion: doc.ServerDevVersion || '0.0.0.1',
    IsOnline: doc.IsOnline ?? true,
    IsDevOnline: doc.IsDevOnline ?? false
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
    const doc = getDBStatus().connected ? await ServerInfo.findOne().lean() : null;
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

// Complete categorized inventory matching HSHO's real `inventory` object + all currency aliases
// Kept clean without triple-duplication so it stays fast (~500 KB max instead of 5,061 KB)
router.all('/player/inventory/getAll', async (req, res) => {
  const catalog = inventoryService.loadCatalog();
  const defaultQty = Number.parseInt(process.env.FREE_CONSUMABLE_QUANTITY || '999', 10) || 999;

  const byCat = {
    characters: [],
    skins: [],
    costumes: [],
    heads: [],
    backs: [],
    cosmetics: [],
    perkActive: [],
    perkPassive: [],
    consumables: [],
    curseRelics: [],
    offerings: [],
    rituals: [],
    talismans: [],
    effects: [],
    emotes: [],
    poses: [],
    profiles: [],
    stickers: [],
    bundles: [],
    currencies: []
  };

  const catMap = {
    character: 'characters',
    skin: 'skins',
    costume: 'costumes',
    head: 'heads',
    back: 'backs',
    cosmetic: 'cosmetics',
    perk_active: 'perkActive',
    perk_passive: 'perkPassive',
    consumable: 'consumables',
    curserelic: 'curseRelics',
    offering: 'offerings',
    ritual: 'rituals',
    talisman: 'talismans',
    effect: 'effects',
    emote: 'emotes',
    pose: 'poses',
    profile: 'profiles',
    sticker: 'stickers',
    bundle: 'bundles',
    currency: 'currencies'
  };

  for (const item of catalog) {
    const key = catMap[item.category];
    if (!key) continue;
    const qty = item.category === 'consumable' || item.category === 'offering' || item.category === 'ritual'
      ? defaultQty
      : 1;
    byCat[key].push({
      id: item.itemId,
      itemId: item.itemId,
      quantity: qty,
      owned: true,
      unlocked: true
    });
  }

  byCat.perks = [...byCat.perkActive, ...byCat.perkPassive];
  const characterIds = byCat.characters.map((x) => x.itemId);
  const flatItems = catalog.map((i) => ({
    id: i.itemId,
    itemId: i.itemId,
    shortCode: i.itemId,
    category: i.category,
    quantity: i.category === 'consumable' || i.category === 'offering' || i.category === 'ritual' ? defaultQty : 1,
    owned: true,
    unlocked: true
  }));

  let coinVal = 5000;
  let gemVal = 5000;
  let tokenVal = 5000;
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      coinVal = resolved.player.coin ?? 5000;
      gemVal = resolved.player.amethyst ?? 5000;
      tokenVal = resolved.player.amulet ?? 5000;
    }
  }

  return res.status(200).json({
    status: 1,
    unlockAll: true,
    price: 0,
    totalCount: catalog.length,
    coin: coinVal,
    gem: gemVal,
    token: tokenVal,
    amethyst: gemVal,
    amulet: tokenVal,
    Coin: coinVal,
    Gem: gemVal,
    Token: tokenVal,
    CharacterList: characterIds,
    items: flatItems,
    data: byCat
  });
});

// Fast, complete item list (~280 KB instead of 4,182 KB)
function handleListAllItems(_req, res) {
  const catalog = inventoryService.loadCatalog();
  const compactList = catalog.map((i) => ({
    id: i.itemId,
    itemId: i.itemId,
    shortCode: i.itemId,
    category: i.category,
    price: 0,
    currencyCosts: { COIN: 0, GEM: 0, TOKEN: 0 },
    tags: inferTagsForItem(i.itemId, i.category),
    unlocked: true
  }));
  return res.status(200).json({
    status: 1,
    unlockAll: true,
    totalCount: compactList.length,
    items: compactList,
    data: compactList
  });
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
  const list = inventoryService.getItemsByCategory('curserelic');
  return res.json({ status: 1, count: list.length, data: list });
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

    const cleaned = { ...body };
    delete cleaned.session_token;
    delete cleaned.sessionToken;
    delete cleaned.token;

    const nextSlots = cleaned.slots !== undefined
      ? cleaned.slots
      : (cleaned.characterSlot !== undefined ? cleaned.characterSlot : cleaned);

    const update = {
      characterSlot: nextSlots,
      lastOnline: new Date()
    };
    if (cleaned.role === 'survivor' || cleaned.role === 'hunter') {
      update.role = cleaned.role;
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
          Coin: resolved.player.coin ?? 5000,
          Gem: resolved.player.amethyst ?? 5000,
          Token: resolved.player.amulet ?? 5000,
          stickerSlot: resolved.player.stickerSlot || {}
        }
      });
    }
  }
  return res.status(200).json({ status: 1, data: { profile: {}, Coin: 5000, Gem: 5000, Token: 5000 } });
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
  let coinVal = 5000;
  let gemVal = 5000;
  let tokenVal = 5000;
  let playerRecord = {};
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      coinVal = resolved.player.coin ?? 5000;
      gemVal = resolved.player.amethyst ?? 5000;
      tokenVal = resolved.player.amulet ?? 5000;
      playerRecord = resolved.player.playerRecord || {};
    }
  }
  return res.status(200).json({
    status: 1,
    coin: coinVal,
    gem: gemVal,
    token: tokenVal,
    amethyst: gemVal,
    amulet: tokenVal,
    Coin: coinVal,
    Gem: gemVal,
    Token: tokenVal,
    data: {
      playerRecord,
      coin: coinVal,
      gem: gemVal,
      token: tokenVal,
      amethyst: gemVal,
      amulet: tokenVal,
      Coin: coinVal,
      Gem: gemVal,
      Token: tokenVal
    }
  });
});

router.all('/player/gethan', async (req, res) => {
  let coinVal = 5000;
  let gemVal = 5000;
  let tokenVal = 5000;
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      coinVal = resolved.player.coin ?? 5000;
      gemVal = resolved.player.amethyst ?? 5000;
      tokenVal = resolved.player.amulet ?? 5000;
    }
  }
  return res.status(200).json({
    status: 1,
    coin: coinVal,
    gem: gemVal,
    token: tokenVal,
    amethyst: gemVal,
    amulet: tokenVal,
    Coin: coinVal,
    Gem: gemVal,
    Token: tokenVal,
    data: {
      coin: coinVal,
      gem: gemVal,
      token: tokenVal,
      amethyst: gemVal,
      amulet: tokenVal,
      Coin: coinVal,
      Gem: gemVal,
      Token: tokenVal
    }
  });
});

// ---------- STORE, GHOSTMARKET & PRODUCT LISTING (REAL TAG FILTER + SHORTCODE) ----------

function inferTagsForItem(itemId, category) {
  const id = String(itemId || '');
  const tags = [String(category || 'item').toLowerCase()];
  if (id.includes('Hunter_') || id.includes('_Hun_') || id.includes('Warden')) tags.push('hunter', 'warden');
  if (id.includes('Survivor_') || id.includes('_Sur_') || id.includes('Visitor')) tags.push('survivor', 'visitor');
  if (category === 'character') tags.push('character');
  if (category === 'skin' || category === 'costume') tags.push('skin', 'costume');
  if (category === 'effect') tags.push('effect', 'summon');
  if (category === 'perk_active' || category === 'perk_passive') tags.push('perk');
  if (category === 'bundle') tags.push('bundle');
  return [...new Set(tags)];
}

function buildVirtualGood(itemId, category) {
  return {
    id: itemId,
    itemId,
    shortCode: itemId,
    name: itemId,
    description: '',
    category,
    type: category,
    tags: inferTagsForItem(itemId, category),
    price: 0,
    currency: 'COIN',
    currencyCosts: { COIN: 0, GEM: 0, TOKEN: 0 },
    isFree: true,
    unlocked: true,
    owned: true,
    maxQuantity: 1,
    propertySet: { itemId, category, isFree: true }
  };
}

function getAllStoreProducts(filterTags = null) {
  const raw = inventoryService.loadCatalog();
  // Include characters, skins, bundles, effects, perks, costumes for full store/filter coverage
  const storeCats = new Set(['character', 'bundle', 'effect', 'skin', 'costume', 'perk_active', 'perk_passive']);
  const selected = raw.filter((i) => storeCats.has(i.category));
  let products = selected.map((i) => buildVirtualGood(i.itemId, i.category));

  if (Array.isArray(filterTags) && filterTags.length > 0) {
    const wanted = filterTags.map((t) => String(t).toLowerCase()).filter((t) => t && t !== 'all');
    if (wanted.length > 0) {
      products = products.filter((p) => wanted.every((w) => p.tags.includes(w)));
    }
  }
  return products.slice(0, 300);
}

router.all('/store/list', (_req, res) => {
  const products = getAllStoreProducts();
  return res.json({ status: 1, error: null, store: products, products, virtualGoods: products, data: products });
});

router.all('/productlisting/list', (_req, res) => {
  const products = getAllStoreProducts();
  return res.json({ status: 1, error: null, products, list: products, virtualGoods: products, data: products });
});

router.all('/store/ghostmarket/list', (_req, res) => {
  const products = getAllStoreProducts();
  return res.json({ status: 1, error: null, store: products, products, items: products, data: products });
});

// REAL tag filtering! The game sends { tags: ["character", "hunter"] } or { tags: ["effect", "hunter"] }
router.all('/store/productlisting/list/tag', (req, res) => {
  const tags = (req.body && Array.isArray(req.body.tags)) ? req.body.tags : [];
  const filtered = getAllStoreProducts(tags);
  return res.json({
    status: 1,
    error: null,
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

// ---------- GACHA & TREASURE / GREEDY POT (FREE) ----------

router.all('/gacha/static/api/banner', (_req, res) => {
  const banners = readStaticJson('gacha/banners.json', []);
  return res.json({ status: 1, data: banners });
});

// Greedy Pot / Lootbox Go stats (fixed HTTP 404 from api-requests.log)
router.all(['/lootboxgo/api/stat', '/lootboxgo/api/get', '/lootboxgo/api/list'], (req, res) => {
  const shortCode = (req.query && req.query.loot_box_short_code) || 'Default_Gacha';
  return res.json({
    status: 1,
    error: null,
    loot_box_short_code: shortCode,
    data: {
      loot_box_short_code: shortCode,
      total_open: 0,
      pity: 0,
      max_pity: 100,
      rates: {
        common: 60,
        rare: 25,
        epic: 10,
        legendary: 5
      }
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

router.all('/treasure/api/progress/get', (_req, res) => {
  const pots = readStaticJson('pots/pots.json', []);
  return res.json({ status: 1, data: { progress: 0, pots } });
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

        await Player.findOneAndUpdate(
          { steamId: resolved.player.steamId },
          {
            $set: {
              playerRecord: { ...existingRecord, lastMatch: cleaned, lastMatchAt: new Date() },
              lastOnline: new Date()
            }
          }
        );
      }
    }
    return res.json({ status: 1, error: null, message: 'result saved' });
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
router.all('/immortal/get', (_req, res) => res.json({ status: 1, data: {} }));
router.all('/bonus/api/get_bonus_data', (_req, res) => res.json({ status: 1, data: {} }));
router.all('/mailbox/get', (_req, res) => res.json({ status: 1, data: [] }));

// Extended HSHO subsystem routes
router.use(liveExtendedRoutes);

// Log any remaining unknown /live routes
router.use((req, res) => {
  console.warn(`[LIVE 404] ${req.method} /live${req.url}`);
  return res.status(404).json({ status: 0, error: 'live_route_not_found', path: `/live${req.url}` });
});

module.exports = router;
