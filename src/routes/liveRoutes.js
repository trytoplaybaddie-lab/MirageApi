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

/**
 * Helper to look up player by session_token (or x-steam-id header fallback).
 */
async function getPlayerFromRequest(req, res) {
  if (!getDBStatus().connected) {
    res.status(503).json({ status: 0, error: 'database_disconnected' });
    return null;
  }

  const resolved = await resolvePlayerByToken(req);
  if (!resolved.player) {
    res.status(401).json({
      status: 0,
      error: resolved.message,
      errorCode: resolved.error
    });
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

// POST /live/player/authen
router.post('/player/authen', async (req, res, next) => {
  try {
    const result = await authService.loginStarter(req.body || {}, req.headers || {});
    return res.status(200).json(result);
  } catch (err) {
    next(err);
  }
});

// GET|POST /live/player/gameplay/checkversion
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

// GET|POST /live/player/gameplay/authenstatus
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

// ---------- INVENTORY & ITEMS (ALL 3,429 ITEMS FREE) ----------

// GET|POST /live/player/inventory/getAll
router.all('/player/inventory/getAll', async (req, res) => {
  const all = inventoryService.getAllItemsGrouped();
  let savedInventory = {};
  let playerDoc = null;
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      playerDoc = resolved.player;
      savedInventory = resolved.player.inventory || {};
    }
  }
  const coinVal = playerDoc ? (playerDoc.coin ?? 5000) : 5000;
  const gemVal = playerDoc ? (playerDoc.amethyst ?? 5000) : 5000;
  const tokenVal = playerDoc ? (playerDoc.amulet ?? 5000) : 5000;
  const characterIds = (all.inventoryByCategory.characters || []).map((x) => x.itemId);

  return res.status(200).json({
    status: 1,
    unlockAll: all.unlockAll,
    price: 0,
    totalCount: all.totalCount,
    Coin: coinVal,
    Gem: gemVal,
    Token: tokenVal,
    coin: coinVal,
    gem: gemVal,
    token: tokenVal,
    amethyst: gemVal,
    amulet: tokenVal,
    CharacterList: characterIds,
    ...all.inventoryByCategory,
    items: all.items,
    grouped: all.grouped,
    data: {
      ...all.inventoryByCategory,
      ...savedInventory,
      unlockAll: all.unlockAll,
      totalCount: all.totalCount,
      Coin: coinVal,
      Gem: gemVal,
      Token: tokenVal,
      coin: coinVal,
      gem: gemVal,
      token: tokenVal,
      amethyst: gemVal,
      amulet: tokenVal,
      CharacterList: characterIds,
      items: all.items,
      grouped: all.grouped
    }
  });
});

// GET|POST /live/item/listall (FIXED typo from /live/ilem/listall)
function handleListAllItems(_req, res) {
  const all = inventoryService.getAllItemsGrouped();
  return res.status(200).json({
    status: 1,
    unlockAll: all.unlockAll,
    totalCount: all.totalCount,
    categories: all.categories,
    ...all.inventoryByCategory,
    items: all.items,
    grouped: all.grouped,
    data: {
      ...all.inventoryByCategory,
      items: all.items,
      totalCount: all.totalCount
    }
  });
}
router.all('/item/listall', handleListAllItems);
router.all('/ilem/listall', handleListAllItems);

// Category shortcuts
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
  return res.json({ status: 1, count: list.length, relics: list, data: list });
});

// ---------- CHARACTER SLOT, PROFILE, STICKER, CURRENCY ----------

// GET|POST /live/player/characterslot/get
router.all('/player/characterslot/get', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      const saved = resolved.player.characterSlot || {};
      const payload = saved && typeof saved === 'object' ? saved : {};
      return res.status(200).json({
        status: 1,
        error: null,
        ...payload,
        slots: payload,
        characterSlot: payload,
        role: resolved.player.role || 'survivor',
        data: {
          ...payload,
          characterSlot: payload,
          role: resolved.player.role || 'survivor'
        }
      });
    }
  }
  return res.status(200).json({ status: 1, error: null, slots: {}, characterSlot: {}, data: { characterSlot: {} } });
});

// POST|PUT /live/player/characterslot/edit
router.all('/player/characterslot/edit', async (req, res, next) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const bodyKeys = Object.keys(body);
    console.log('[CharacterSlot EDIT] keys:', bodyKeys.join(', '));
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    // Strip auth fields before persisting the exact slot data sent by the game
    const cleaned = { ...body };
    delete cleaned.session_token;
    delete cleaned.sessionToken;
    delete cleaned.token;

    const existing = player.characterSlot && typeof player.characterSlot === 'object' && !Array.isArray(player.characterSlot)
      ? player.characterSlot
      : {};

    let nextSlot;
    if (cleaned.characterSlot !== undefined) {
      nextSlot = cleaned.characterSlot;
    } else if (cleaned.slots !== undefined) {
      nextSlot = cleaned.slots;
    } else {
      nextSlot = { ...existing, ...cleaned };
    }

    const update = {
      characterSlot: nextSlot,
      lastOnline: new Date()
    };
    if (cleaned.role === 'survivor' || cleaned.role === 'hunter') {
      update.role = cleaned.role;
    }

    const updated = await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $set: update },
      { new: true }
    ).lean();

    const saved = updated.characterSlot || {};
    return res.status(200).json({
      status: 1,
      error: null,
      message: 'slot updated',
      ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}),
      characterSlot: saved,
      role: updated.role,
      data: {
        ...(saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {}),
        characterSlot: saved,
        role: updated.role
      }
    });
  } catch (err) {
    next(err);
  }
});

// GET|POST /live/player/profile/get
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
          coin: resolved.player.coin ?? 5000,
          amethyst: resolved.player.amethyst ?? 5000,
          amulet: resolved.player.amulet ?? 5000,
          stickerSlot: resolved.player.stickerSlot || {}
        }
      });
    }
  }
  return res.status(200).json({ status: 1, data: { profile: {}, coin: 5000, amethyst: 5000, amulet: 5000 } });
});

// POST|PUT /live/player/profile/edit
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

    const { profile, displayName, name } = cleaned;
    const update = { lastOnline: new Date() };
    if (profile !== undefined) update.profile = profile;
    else if (Object.keys(cleaned).length > 0) update.profile = { ...(player.profile || {}), ...cleaned };
    if (displayName !== undefined || name !== undefined) {
      update.displayName = String(displayName || name).trim();
    }

    const updated = await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $set: update },
      { new: true }
    ).lean();

    return res.status(200).json({
      status: 1,
      error: null,
      message: 'profile updated',
      profile: updated.profile,
      displayName: updated.displayName,
      data: {
        profile: updated.profile,
        displayName: updated.displayName
      }
    });
  } catch (err) {
    next(err);
  }
});

// GET|POST /live/player/sticker/get
router.all('/player/sticker/get', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      return res.status(200).json({
        status: 1,
        data: { stickerSlot: resolved.player.stickerSlot || {} }
      });
    }
  }
  return res.status(200).json({ status: 1, data: { stickerSlot: {} } });
});

// POST|PUT /live/player/sticker/edit
router.all('/player/sticker/edit', async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const { stickerSlot, stickers } = req.body || {};
    const nextStickerSlot = stickerSlot !== undefined ? stickerSlot : (stickers !== undefined ? stickers : req.body);

    const updated = await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $set: { stickerSlot: nextStickerSlot, lastOnline: new Date() } },
      { new: true }
    ).lean();

    return res.status(200).json({
      status: 1,
      message: 'sticker updated',
      data: { stickerSlot: updated.stickerSlot }
    });
  } catch (err) {
    next(err);
  }
});

// GET|POST /live/player/playerstat/get
router.all('/player/playerstat/get', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      return res.status(200).json({
        status: 1,
        stats: resolved.player.playerRecord || {},
        data: {
          playerRecord: resolved.player.playerRecord || {},
          coin: resolved.player.coin ?? 5000,
          amethyst: resolved.player.amethyst ?? 5000,
          amulet: resolved.player.amulet ?? 5000
        }
      });
    }
  }
  return res.status(200).json({ status: 1, stats: {}, data: { coin: 5000, amethyst: 5000, amulet: 5000 } });
});

// GET|POST /live/player/gethan (currencies: coin, amethyst, amulet)
router.all('/player/gethan', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      return res.status(200).json({
        status: 1,
        data: {
          coin: resolved.player.coin ?? 5000,
          amethyst: resolved.player.amethyst ?? 5000,
          amulet: resolved.player.amulet ?? 5000
        }
      });
    }
  }
  return res.status(200).json({ status: 1, data: { coin: 5000, amethyst: 5000, amulet: 5000 } });
});

// ---------- STORE & PRODUCT LISTING (FREE) ----------

router.all('/store/list', (req, res) => {
  console.log('[Store List] keys:', Object.keys(req.body || {}).join(', '));
  const items = readStaticJson('store/store.json', []);
  return res.json({
    status: 1,
    error: null,
    store: items,
    products: items,
    list: items,
    data: {
      store: items,
      products: items,
      list: items,
      items
    }
  });
});

router.all('/productlisting/list', (req, res) => {
  console.log('[ProductListing] keys:', Object.keys(req.body || {}).join(', '));
  const items = readStaticJson('store/store.json', []);
  return res.json({
    status: 1,
    error: null,
    products: items,
    list: items,
    data: {
      products: items,
      list: items,
      items
    }
  });
});

router.all('/store/productlisting/list/tag', (_req, res) => {
  return res.json({
    status: 1,
    tags: ['all', 'character', 'skin', 'costume', 'bundle', 'free'],
    data: ['all', 'character', 'skin', 'costume', 'bundle', 'free']
  });
});

router.all('/store/buy', async (req, res) => {
  const { itemId, productId } = req.body || {};
  const id = itemId || productId || 'unknown';
  return res.json({
    status: 1,
    message: 'Purchased for free.',
    data: { itemId: id, pricePaid: 0, unlocked: true }
  });
});

// ---------- GACHA (FREE ROLLS) ----------

router.all('/gacha/static/api/banner', (_req, res) => {
  const banners = readStaticJson('gacha/banners.json', []);
  return res.json({ status: 1, banners, data: banners });
});

router.all('/gacha/roll', (req, res) => {
  const count = Math.min(Math.max(Number((req.body && req.body.count) || 1), 1), 10);
  const pool = inventoryService.getAllItemsGrouped().items;
  const rewards = [];
  for (let i = 0; i < count; i++) {
    if (pool.length === 0) break;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    rewards.push({ ...picked, cost: 0 });
  }
  return res.json({ status: 1, cost: 0, rewards, data: rewards });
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

router.all('/matchmaking/maps', (_req, res) => {
  const maps = matchmakingService.getMaps();
  return res.json({ status: 1, data: maps });
});

router.all('/matchmaking/regions', (_req, res) => {
  const regions = matchmakingService.getRegions();
  return res.json({ status: 1, data: regions });
});

// ---------- GAMEPLAY, IMMORTAL, BONUS, MAILBOX, TREASURE ----------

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
              playerRecord: {
                ...existingRecord,
                lastMatch: cleaned,
                lastMatchAt: new Date()
              },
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
      return res.json({ status: 1, immortal: resolved.player.immortalData || [], data: resolved.player.immortalData || [] });
    }
  }
  return res.json({ status: 1, immortal: [], data: [] });
});
router.all('/immortal/player/getmatch', (_req, res) => res.json({ status: 1, match: null, data: null }));
router.all('/immortal/get', (_req, res) => res.json({ status: 1, data: {} }));
router.all('/bonus/api/get_bonus_data', (_req, res) => res.json({ status: 1, bonus: {}, data: {} }));
router.all('/mailbox/get', (_req, res) => res.json({ status: 1, mails: [], data: [] }));
router.all('/treasure/api/progress/get', (_req, res) => {
  const pots = readStaticJson('pots/pots.json', []);
  return res.json({ status: 1, progress: 0, pots, data: { progress: 0, pots } });
});
router.all('/player/perks/get', (_req, res) => {
  const perks = readStaticJson('exprk/perks.json', []);
  return res.json({ status: 1, count: perks.length, perks, data: perks });
});

// EXP / Rank table called by game client (caught 404 in launcher-net.log)
router.all(['/exprk/api/table', '/exprk/api/get', '/exprk/table'], (_req, res) => {
  const perks = readStaticJson('exprk/perks.json', []);
  const table = Array.from({ length: 100 }, (_, i) => ({
    level: i + 1,
    exp: (i + 1) * 1000,
    totalExp: ((i + 1) * (i + 2) * 500)
  }));
  return res.json({
    status: 1,
    table,
    perks,
    data: { table, perks }
  });
});

// Extended HSHO subsystem routes (events, quests, battlepass, greedy pot, party, lobby, 4v4, ranked, friends, config, etc.)
router.use(liveExtendedRoutes);

// Log any remaining unknown /live routes so we can add exact handlers if needed
router.use((req, res) => {
  console.warn(`[LIVE 404] ${req.method} /live${req.url}`);
  return res.status(404).json({ status: 0, error: 'live_route_not_found', path: `/live${req.url}` });
});

module.exports = router;
