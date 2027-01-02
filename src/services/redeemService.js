const RedeemCode = require('../models/RedeemCode');
const Player = require('../models/Player');
const { getDBStatus } = require('../config/db');
const { calculateLevelUp } = require('./levelService');

// Built-in default codes so redeem works immediately out of the box
const DEFAULT_CODES = [
  {
    code: 'MIRAGEWELCOME',
    description: 'Welcome gift: 5,000 Coin, 2,000 Amethyst, 5 Greedy Pots',
    rewards: { coin: 5000, amethyst: 2000, amulet: 1000, lootBoxAmount: 5, bulletAmount: 0, exp: 1000, items: [] },
    maxUses: 0,
    isActive: true
  },
  {
    code: 'MIRAGEPOT5',
    description: 'Bonus 5 Greedy Pots + 1,000 EXP',
    rewards: { coin: 0, amethyst: 0, amulet: 0, lootBoxAmount: 5, bulletAmount: 0, exp: 1000, items: [] },
    maxUses: 0,
    isActive: true
  }
];

let _seeded = false;

async function ensureDefaultCodesSeeded() {
  if (_seeded || !getDBStatus().connected) return;
  _seeded = true;
  try {
    for (const def of DEFAULT_CODES) {
      await RedeemCode.updateOne(
        { code: def.code },
        { $setOnInsert: { ...def, usedCount: 0, usedBy: [] } },
        { upsert: true }
      );
    }
  } catch (err) {
    _seeded = false;
    console.warn('[Redeem] Seed warning:', err.message);
  }
}

function normalizeCode(raw) {
  return String(raw || '').trim().toUpperCase();
}

function sanitizeRewards(input = {}) {
  const safeNum = (v) => {
    const n = Math.floor(Number(v) || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const items = Array.isArray(input.items)
    ? input.items
        .map((it) => {
          if (typeof it === 'string') return { shortCode: it.trim(), amount: 1 };
          if (it && typeof it === 'object' && (it.shortCode || it.itemId || it.id)) {
            return {
              shortCode: String(it.shortCode || it.itemId || it.id).trim(),
              amount: Math.max(1, safeNum(it.amount || it.qty || 1))
            };
          }
          return null;
        })
        .filter(Boolean)
    : [];

  return {
    coin: safeNum(input.coin),
    amethyst: safeNum(input.amethyst ?? input.gem),
    amulet: safeNum(input.amulet ?? input.token),
    lootBoxAmount: safeNum(input.lootBoxAmount ?? input.pot ?? input.greedyPot),
    bulletAmount: safeNum(input.bulletAmount ?? input.bulletPot),
    exp: safeNum(input.exp),
    items
  };
}

async function listCodes() {
  if (!getDBStatus().connected) return DEFAULT_CODES;
  await ensureDefaultCodesSeeded();
  return RedeemCode.find().sort({ createdAt: -1 }).lean();
}

async function upsertCode(payload = {}) {
  const code = normalizeCode(payload.code);
  if (!code || code.length < 2) {
    throw Object.assign(new Error('Valid code is required.'), { statusCode: 400 });
  }
  const update = {
    code,
    description: String(payload.description || '').trim(),
    rewards: sanitizeRewards(payload.rewards || payload),
    maxUses: Math.max(0, Math.floor(Number(payload.maxUses) || 0)),
    isActive: payload.isActive !== undefined ? Boolean(payload.isActive) : true,
    expiresAt: payload.expiresAt ? new Date(payload.expiresAt) : null
  };
  return RedeemCode.findOneAndUpdate(
    { code },
    { $set: update, $setOnInsert: { usedCount: 0, usedBy: [] } },
    { new: true, upsert: true }
  ).lean();
}

async function deleteCode(rawCode) {
  const code = normalizeCode(rawCode);
  return RedeemCode.findOneAndDelete({ code }).lean();
}

async function redeemCodeForPlayer(player, rawCode) {
  const code = normalizeCode(rawCode);
  if (!code) {
    return { ok: false, statusCode: 400, error: 'Code is required.' };
  }
  if (!player || !player.steamId) {
    return { ok: false, statusCode: 401, error: 'Player authentication required.' };
  }

  await ensureDefaultCodesSeeded();
  const doc = await RedeemCode.findOne({ code }).lean();
  if (!doc) {
    return { ok: false, statusCode: 404, error: 'Invalid redeem code.' };
  }
  if (!doc.isActive) {
    return { ok: false, statusCode: 400, error: 'This code is disabled.' };
  }
  if (doc.expiresAt && new Date(doc.expiresAt).getTime() < Date.now()) {
    return { ok: false, statusCode: 400, error: 'This code has expired.' };
  }
  if (doc.maxUses > 0 && Number(doc.usedCount || 0) >= doc.maxUses) {
    return { ok: false, statusCode: 400, error: 'This code has reached its max uses.' };
  }
  if (Array.isArray(doc.usedBy) && doc.usedBy.includes(player.steamId)) {
    return { ok: false, statusCode: 409, error: 'You have already redeemed this code.' };
  }

  // Atomically claim the code for this player to prevent double-redeem races
  const claimed = await RedeemCode.findOneAndUpdate(
    {
      code,
      isActive: true,
      usedBy: { $ne: player.steamId },
      ...(doc.maxUses > 0 ? { usedCount: { $lt: doc.maxUses } } : {})
    },
    {
      $inc: { usedCount: 1 },
      $addToSet: { usedBy: player.steamId }
    },
    { new: true }
  ).lean();

  if (!claimed) {
    return { ok: false, statusCode: 409, error: 'Code already redeemed or unavailable.' };
  }

  const rewards = sanitizeRewards(claimed.rewards);
  const incOps = {};
  if (rewards.coin > 0) incOps.coin = rewards.coin;
  if (rewards.amethyst > 0) incOps.amethyst = rewards.amethyst;
  if (rewards.amulet > 0) incOps.amulet = rewards.amulet;
  if (rewards.lootBoxAmount > 0) incOps['inventory.lootBoxAmount'] = (incOps['inventory.lootBoxAmount'] || 0) + rewards.lootBoxAmount;
  if (rewards.bulletAmount > 0) incOps['inventory.bulletAmount'] = (incOps['inventory.bulletAmount'] || 0) + rewards.bulletAmount;

  let levelResult = null;
  const setOps = { lastOnline: new Date() };
  if (rewards.exp > 0) {
    levelResult = calculateLevelUp(player, rewards.exp);
    Object.assign(setOps, levelResult.updateSet);
    for (const [k, v] of Object.entries(levelResult.updateInc)) {
      incOps[k] = (incOps[k] || 0) + v;
    }
  }

  if (Array.isArray(rewards.items) && rewards.items.length > 0) {
    for (const it of rewards.items) {
      if (it.shortCode) {
        incOps[`inventory.items.${it.shortCode}`] = (incOps[`inventory.items.${it.shortCode}`] || 0) + it.amount;
      }
    }
  }

  const updateQuery = { $set: setOps };
  if (Object.keys(incOps).length > 0) updateQuery.$inc = incOps;

  const updatedPlayer = await Player.findOneAndUpdate(
    { steamId: player.steamId },
    updateQuery,
    { new: true }
  ).lean();

  return {
    ok: true,
    code,
    rewards,
    levelUp: levelResult && levelResult.levelsGained > 0 ? {
      previousLevel: levelResult.previousLevel,
      newLevel: levelResult.level,
      levelsGained: levelResult.levelsGained,
      potsAwarded: levelResult.potsAwarded
    } : null,
    currentCurrency: {
      coin: updatedPlayer ? (updatedPlayer.coin ?? 5000) : 5000,
      amethyst: updatedPlayer ? (updatedPlayer.amethyst ?? 5000) : 5000,
      amulet: updatedPlayer ? (updatedPlayer.amulet ?? 5000) : 5000
    },
    lootBoxAmount: updatedPlayer?.inventory?.lootBoxAmount ?? 0,
    bulletAmount: updatedPlayer?.inventory?.bulletAmount ?? 0
  };
}

module.exports = {
  ensureDefaultCodesSeeded,
  listCodes,
  upsertCode,
  deleteCode,
  redeemCodeForPlayer
};
