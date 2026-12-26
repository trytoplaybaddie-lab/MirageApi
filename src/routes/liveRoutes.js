const express = require('express');
const Player = require('../models/Player');
const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');
const authService = require('../services/authService');
const inventoryService = require('../services/inventoryService');
const { resolvePlayerByToken } = require('../middleware/authMiddleware');

const router = express.Router();

/**
 * Helper to look up player by session_token (per HSHO CON.txt).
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
    let doc = null;
    if (getDBStatus().connected) {
      doc = await ServerInfo.findOne().lean();
    }

    const serverInfo = doc
      ? {
          correctversion: doc.correctversion ?? true,
          serverVersion: doc.serverVersion || doc.version || '1.0.6.0',
          ServerDevVersion: doc.ServerDevVersion || '0.0.0.1',
          IsOnline: doc.IsOnline ?? true,
          IsDevOnline: doc.IsDevOnline ?? false
        }
      : {
          correctversion: true,
          serverVersion: '1.0.6.0',
          ServerDevVersion: '0.0.0.1',
          IsOnline: true,
          IsDevOnline: false
        };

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

// GET|POST /live/player/inventory/getAll
router.all('/player/inventory/getAll', async (req, res) => {
  const all = inventoryService.getAllItemsGrouped();
  let savedInventory = {};
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player && resolved.player.inventory) {
      savedInventory = resolved.player.inventory;
    }
  }
  return res.status(200).json({
    status: 1,
    unlockAll: all.unlockAll,
    price: 0,
    items: all.items,
    grouped: all.grouped,
    data: {
      ...savedInventory,
      unlockAll: all.unlockAll,
      items: all.items,
      grouped: all.grouped
    }
  });
});

// GET|POST /live/player/characterslot/get
router.all('/player/characterslot/get', async (req, res) => {
  if (getDBStatus().connected) {
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      return res.status(200).json({
        status: 1,
        slots: resolved.player.characterSlot || {},
        data: { characterSlot: resolved.player.characterSlot || {}, role: resolved.player.role || 'survivor' }
      });
    }
  }
  return res.status(200).json({ status: 1, slots: {}, data: { characterSlot: {} } });
});

// POST|PUT /live/player/characterslot/edit
router.all('/player/characterslot/edit', async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const { characterSlot, slots, role } = req.body || {};
    const update = {};
    if (characterSlot !== undefined || slots !== undefined) {
      update.characterSlot = characterSlot !== undefined ? characterSlot : slots;
    }
    if (role === 'survivor' || role === 'hunter') {
      update.role = role;
    }

    const updated = await Player.findOneAndUpdate(
      { steamId: player.steamId },
      { $set: { ...update, lastOnline: new Date() } },
      { new: true }
    ).lean();

    return res.status(200).json({
      status: 1,
      message: 'slot updated',
      data: {
        characterSlot: updated.characterSlot,
        role: updated.role
      }
    });
  } catch (err) {
    next(err);
  }
});

// POST|PUT /live/player/profile/edit
router.all('/player/profile/edit', async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const { profile, displayName, name } = req.body || {};
    const update = { lastOnline: new Date() };
    if (profile !== undefined) update.profile = profile;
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
      message: 'profile updated',
      data: {
        profile: updated.profile,
        displayName: updated.displayName
      }
    });
  } catch (err) {
    next(err);
  }
});

// POST|PUT /live/player/sticker/edit
router.all('/player/sticker/edit', async (req, res, next) => {
  try {
    const player = await getPlayerFromRequest(req, res);
    if (!player) return;

    const { stickerSlot, stickers } = req.body || {};
    const nextStickerSlot = stickerSlot !== undefined ? stickerSlot : stickers;
    if (nextStickerSlot === undefined) {
      return res.status(400).json({ status: 0, error: 'stickerSlot is required' });
    }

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
  return res.status(200).json({ status: 1, stats: {}, data: {} });
});

// GET|POST /live/player/gethan (currencies / balance)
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

// Standard safe responses for other /live endpoints the game checks during startup
router.all('/player/curserelic/get', (_req, res) => res.json({ status: 1, relics: [], data: [] }));
router.all('/player/gameplay/endgameresult', (_req, res) => res.json({ status: 1, message: 'result saved' }));
router.all('/player/gameplay/callback', (_req, res) => res.json({ status: 1 }));
router.all('/player/gameplay/endgamestatus', (_req, res) => res.json({ status: 1, ended: true }));
router.all('/productlisting/list', (_req, res) => res.json({ status: 1, products: [], data: [] }));
router.all('/ilem/listall', (_req, res) => {
  const all = inventoryService.getAllItemsGrouped();
  return res.json({ status: 1, items: all.items, data: all.items });
});
router.all('/store/list', (_req, res) => res.json({ status: 1, store: [], data: [] }));
router.all('/store/productlisting/list/tag', (_req, res) => res.json({ status: 1, tags: [], data: [] }));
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
router.all('/gacha/static/api/banner', (_req, res) => res.json({ status: 1, banners: [], data: [] }));
router.all('/treasure/api/progress/get', (_req, res) => res.json({ status: 1, progress: 0, data: { progress: 0 } }));

module.exports = router;
