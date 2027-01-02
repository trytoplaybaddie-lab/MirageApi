const express = require('express');
const fs = require('fs');
const path = require('path');
const Player = require('../models/Player');
const inventoryService = require('../services/inventoryService');
const matchmakingService = require('../services/matchmakingService');
const redeemService = require('../services/redeemService');
const { resolvePlayerByToken } = require('../middleware/authMiddleware');
const { getDBStatus } = require('../config/db');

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

// ---------- EVENTS / CAMPAIGNS / ANNOUNCEMENTS ----------
router.all(['/event/list', '/event/get', '/events/list', '/campaign/list', '/campaigns/list'], (_req, res) => {
  return res.json({ status: 1, events: [], campaigns: [], data: [] });
});
router.all(['/announcement/list', '/news/list', '/notice/list'], (_req, res) => {
  return res.json({
    status: 1,
    data: [{ id: 'mirage_welcome', title: 'Welcome to HSHO:Mirage', body: 'All items unlocked for free.' }]
  });
});

// ---------- QUESTS / ACHIEVEMENTS / BATTLE PASS / DAILY LOGIN ----------
router.all(['/quest/get', '/quest/list', '/player/quest/get', '/dailyquest/get', '/weeklyquest/get'], (_req, res) => {
  return res.json({ status: 1, quests: [], daily: [], weekly: [], data: [] });
});
router.all(['/quest/claim', '/quest/progress', '/achievement/get', '/achievement/claim'], (_req, res) => {
  return res.json({ status: 1, claimed: true, data: {} });
});
router.all(['/battlepass/get', '/seasonpass/get', '/pass/get', '/pass/progress'], (_req, res) => {
  return res.json({ status: 1, level: 100, exp: 0, premium: true, data: { level: 100, premium: true } });
});
router.all(['/loginbonus/get', '/dailylogin/get', '/checkin/get', '/bonus/api/claim'], (_req, res) => {
  return res.json({ status: 1, claimed: true, data: {} });
});

// ---------- GREEDY POT / TREASURE / GACHA ----------
router.all(['/pot/list', '/pot/get', '/greedypot/get', '/greedypot/list'], (_req, res) => {
  const pots = readStaticJson('pots/pots.json', []);
  return res.json({ status: 1, pots, data: pots });
});
router.all(['/pot/open', '/greedypot/open'], (_req, res) => {
  const pool = inventoryService.getAllItemsGrouped().items;
  const reward = pool.length > 0 ? pool[Math.floor(Math.random() * pool.length)] : null;
  return res.json({ status: 1, cost: 0, rewards: reward ? [reward] : [], data: reward ? [reward] : [] });
});
router.all(['/gacha/history', '/gacha/pool', '/gacha/rate', '/gacha/static/api/list'], (_req, res) => {
  const banners = readStaticJson('gacha/banners.json', []);
  return res.json({ status: 1, banners, history: [], data: banners });
});

// ---------- STORE / REDEEM / MAIL ----------
router.all(['/store/featured', '/store/bundle/list', '/store/detail', '/product/list', '/productlisting/get'], (_req, res) => {
  const items = readStaticJson('store/store.json', []);
  return res.json({ status: 1, store: items, products: items, data: items });
});
const REDEEM_PATHS = [
  '/ogilvy/activate',
  '/redeem',
  '/redeem/code',
  '/redeem/use',
  '/redeem/claim',
  '/redeem/api/redeem',
  '/redeemcode',
  '/redeemcode/use',
  '/redeemcode/api/redeem',
  '/code/redeem',
  '/coupon/redeem',
  '/store/redeem',
  '/store/redeem/code',
  '/store/redeemcode',
  '/player/redeem',
  '/player/redeem/code',
  '/player/code/redeem',
  '/horrorpass/redeem',
  '/pass/redeem',
  '/webinflu/redeem',
  '/lootboxgo/api/redeem'
];

function extractRedeemCode(req) {
  const b = (req.body && typeof req.body === 'object') ? req.body : {};
  const q = (req.query && typeof req.query === 'object') ? req.query : {};
  const keys = ['code', 'redeemCode', 'redeem_code', 'redeemcode', 'coupon', 'couponCode', 'giftCode', 'itemCode', 'key', 'serial', 'voucher', 'shortCode'];
  for (const k of keys) {
    if (b[k] !== undefined && String(b[k]).trim() !== '') return String(b[k]).trim();
    if (q[k] !== undefined && String(q[k]).trim() !== '') return String(q[k]).trim();
  }
  return '';
}

router.all(REDEEM_PATHS, async (req, res, next) => {
  try {
    const code = extractRedeemCode(req);
    console.log(`[Redeem] ${req.method} ${req.originalUrl} | code="${code}" | bodyKeys=[${Object.keys(req.body || {}).join(',')}]`);

    if (!getDBStatus().connected) {
      return res.status(503).json({ status: 0, success: false, error: 'Database unavailable, please try again.' });
    }
    let player = null;
    const resolved = await resolvePlayerByToken(req);
    if (resolved.player) {
      player = resolved.player;
    } else {
      const pid = String((req.body && (req.body.player_id || req.body.playerId || req.body.steamId)) || '').trim();
      if (pid) {
        player = await Player.findOne({ $or: [{ steamId: pid }, { playerId: pid }] }).lean();
      }
    }
    if (!player) {
      return res.status(401).json({ status: 0, success: false, error: 'Player authentication required.' });
    }
    const result = await redeemService.redeemCodeForPlayer(player, code);
    if (!result.ok) {
      console.warn(`[Redeem] Failed for "${code}": ${result.error}`);
      return res.status(result.statusCode || 400).json({ status: 0, success: false, error: result.error, message: result.error });
    }

    const itemAddResult = {};
    if (result.rewards.coin > 0) itemAddResult.coin = result.rewards.coin;
    if (result.rewards.amethyst > 0) itemAddResult.amethyst = result.rewards.amethyst;
    if (result.rewards.amulet > 0) itemAddResult.amulet = result.rewards.amulet;
    if (result.rewards.lootBoxAmount > 0) itemAddResult.Default_Gacha = result.rewards.lootBoxAmount;
    if (result.rewards.bulletAmount > 0) itemAddResult.Bullet_Gacha = result.rewards.bulletAmount;
    if (Array.isArray(result.rewards.items)) {
      for (const it of result.rewards.items) {
        if (it && it.shortCode) itemAddResult[it.shortCode] = (itemAddResult[it.shortCode] || 0) + (it.amount || 1);
      }
    }

    return res.status(200).json({
      status: 1,
      success: true,
      error: null,
      message: `Redeemed ${result.code} successfully!`,
      data: {
        ...result,
        itemAddResult,
        items: itemAddResult
      }
    });
  } catch (err) {
    next(err);
  }
});

// ---------- FRIENDS / PARTY / CUSTOM LOBBY / 4V4 / LEADERBOARD ----------
router.all(['/friend/list', '/friends/list', '/friend/request/list', '/player/friend/list'], (_req, res) => {
  return res.json({ status: 1, friends: [], requests: [], data: [] });
});
router.all(['/friend/add', '/friend/remove', '/friend/accept', '/friend/reject'], (_req, res) => {
  return res.json({ status: 1, data: {} });
});
router.all(['/party/create', '/party/join', '/party/leave', '/party/get', '/party/invite', '/party/kick'], (_req, res) => {
  return res.json({ status: 1, party: null, members: [], data: {} });
});
router.all(['/lobby/create', '/lobby/list', '/lobby/join', '/lobby/leave', '/lobby/setting'], (_req, res) => {
  return res.json({ status: 1, lobbies: [], data: [] });
});
router.all(['/4v4/stat', '/4v4/record', '/4v4/list', '/match/4v4/get', '/matchmaking/4v4/status'], (_req, res) => {
  return res.json({
    status: 1,
    mode: '4v4',
    maps: matchmakingService.getMaps(),
    regions: matchmakingService.getRegions(),
    data: {}
  });
});
router.all(['/ranked/get', '/ranked/season', '/rank/get', '/leaderboard/get', '/ranking/get'], (_req, res) => {
  return res.json({ status: 1, season: 1, rank: 1, points: 1000, leaderboard: [], data: [] });
});

// ---------- SERVER / PING / REPORT / REPLAY / CONFIG ----------
router.all(['/server/region', '/server/regions', '/region/list'], (_req, res) => {
  const regions = matchmakingService.getRegions();
  return res.json({ status: 1, regions, data: regions });
});
router.all(['/server/maps', '/map/list', '/maps/list'], (_req, res) => {
  const maps = matchmakingService.getMaps();
  return res.json({ status: 1, maps, data: maps });
});
router.all(['/server/ping', '/ping', '/time', '/server/time'], (_req, res) => {
  return res.json({ status: 1, serverTime: new Date().toISOString(), timestamp: Date.now() });
});
router.all(['/config/get', '/game/config', '/static/config'], (_req, res) => {
  return res.json({
    status: 1,
    data: {
      version: '1.0.6.0',
      unlockAllItems: true,
      freeStore: true,
      freeGacha: true,
      modes: ['quickplay', 'ranked', '4v4', 'custom'],
      regions: matchmakingService.getRegions()
    }
  });
});
router.all(['/report/player', '/report/bug', '/replay/list', '/replay/get', '/penalty/check'], (_req, res) => {
  return res.json({ status: 1, penalized: false, replays: [], data: [] });
});

module.exports = router;
