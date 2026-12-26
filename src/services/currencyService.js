const Player = require('../models/Player');

// Private server default balance. Any missing, zero, negative or non-numeric
// currency is repaired to this value so the client never shows 0 Coin/Gem/Token.
const DEFAULT_BALANCE = 5000;

function normalizeCurrency(value, fallback = DEFAULT_BALANCE) {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return Math.floor(num);
}

function pickCurrency(player, keys) {
  if (!player || typeof player !== 'object') return DEFAULT_BALANCE;
  for (const key of keys) {
    const value = player[key];
    const num = typeof value === 'number' ? value : Number(value);
    if (Number.isFinite(num) && num > 0) return Math.floor(num);
  }
  return DEFAULT_BALANCE;
}

function getBalanceValues(player) {
  return {
    coin: pickCurrency(player, ['coin', 'Coin', 'COIN']),
    gem: pickCurrency(player, ['amethyst', 'gem', 'Gem', 'GEM']),
    token: pickCurrency(player, ['amulet', 'token', 'Token', 'TOKEN'])
  };
}

// All aliases read by YGGGameServiceFunctionLibrary "YGG GetData PlayerBalance"
// (Coin/Gem/Token) and by the private-server HUD (coin/gem/token/amulet/amethyst).
function buildBalanceObject(player) {
  const { coin, gem, token } = getBalanceValues(player);
  return {
    coin,
    gem,
    token,
    amethyst: gem,
    amulet: token,
    Coin: coin,
    Gem: gem,
    Token: token,
    PlayerBalance: { Coin: coin, Gem: gem, Token: token },
    LootBoxBalance: { Coin: coin, Gem: gem, Token: token }
  };
}

function needsRepair(player) {
  if (!player || typeof player !== 'object') return false;
  return ['coin', 'amethyst', 'amulet', 'Coin', 'Gem', 'Token'].some((key) => {
    if (!(key in player)) return false;
    const num = Number(player[key]);
    return !Number.isFinite(num) || num <= 0;
  });
}

async function repairPlayerCurrencies(filter, knownPlayer = null) {
  const player = knownPlayer || await Player.findOne(filter).lean();
  if (!player || !needsRepair(player)) return false;

  const { coin, gem, token } = getBalanceValues(player);
  const set = {};
  const checkFields = { coin, amethyst: gem, amulet: token, Coin: coin, Gem: gem, Token: token };
  for (const [key, fallback] of Object.entries(checkFields)) {
    if (!(key in player)) continue;
    const num = Number(player[key]);
    if (!Number.isFinite(num) || num <= 0) set[key] = fallback;
  }
  set.coin = coin;
  set.amethyst = gem;
  set.amulet = token;

  await Player.updateOne({ _id: player._id }, { $set: set });
  return true;
}

// Startup sweep for legacy player documents saved with 0 / missing currencies.
async function repairAllPlayerCurrencies() {
  const broken = await Player.find({
    $or: [
      { coin: { $lte: 0 } }, { coin: null }, { coin: { $exists: false } },
      { amethyst: { $lte: 0 } }, { amethyst: null }, { amethyst: { $exists: false } },
      { amulet: { $lte: 0 } }, { amulet: null }, { amulet: { $exists: false } }
    ]
  }).lean();

  for (const player of broken) {
    await repairPlayerCurrencies({ _id: player._id }, player);
  }
  return broken.length;
}

module.exports = {
  DEFAULT_BALANCE,
  normalizeCurrency,
  getBalanceValues,
  buildBalanceObject,
  needsRepair,
  repairPlayerCurrencies,
  repairAllPlayerCurrencies
};
