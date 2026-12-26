const fs = require('fs');
const path = require('path');
const PlayerInventory = require('../models/PlayerInventory');
const { getDBStatus } = require('../config/db');

const INVENTORY_DIR = path.join(__dirname, '..', '..', 'data', 'static', 'inventory');
const CATALOG_PATH = path.join(INVENTORY_DIR, 'catalog.json');

let _cachedCatalog = null;
let _cachedMtimeMs = 0;
let _cachedDefaults = null;

function isFreeAllEnabled() {
  return process.env.FREE_ALL_ITEMS !== 'false';
}

function normalizeEntry(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const itemId = raw.id || raw.itemId;
  if (!itemId) return null;
  return {
    itemId: String(itemId),
    category: String(raw.c || raw.category || 'item'),
    name: String(raw.name || itemId),
    role: raw.role || 'any',
    defaultQuantity: raw.defaultQuantity,
    price: 0,
    isFree: true
  };
}

function loadCatalog() {
  if (!fs.existsSync(CATALOG_PATH)) {
    return [];
  }

  try {
    const stat = fs.statSync(CATALOG_PATH);
    if (_cachedCatalog && stat.mtimeMs === _cachedMtimeMs) {
      return _cachedCatalog;
    }
    const raw = fs.readFileSync(CATALOG_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    _cachedCatalog = Array.isArray(parsed)
      ? parsed.map(normalizeEntry).filter(Boolean)
      : [];
    _cachedMtimeMs = stat.mtimeMs;
    return _cachedCatalog;
  } catch (err) {
    console.error('[Inventory] Failed to load catalog:', err.message);
    return [];
  }
}

function buildUnlockedItemsFromCatalog(catalog) {
  const defaultConsumableQty = Number.parseInt(process.env.FREE_CONSUMABLE_QUANTITY || '999', 10);
  const safeQty = Number.isNaN(defaultConsumableQty) || defaultConsumableQty < 1 ? 999 : defaultConsumableQty;

  return catalog.map((item) => ({
    id: item.itemId,
    itemId: item.itemId,
    shortCode: item.itemId,
    category: item.category,
    type: item.category,
    name: item.name,
    role: item.role,
    quantity: item.category === 'consumable' || item.category === 'offering' || item.category === 'ritual'
      ? item.defaultQuantity || safeQty
      : 1,
    amount: item.category === 'consumable' || item.category === 'offering' || item.category === 'ritual'
      ? item.defaultQuantity || safeQty
      : 1,
    owned: true,
    unlocked: true,
    isFree: true,
    pricePaid: 0
  }));
}

function getItemsByCategory(category) {
  const cat = String(category || '').toLowerCase();
  const catalog = loadCatalog();
  const filtered = cat ? catalog.filter((i) => i.category.toLowerCase() === cat) : catalog;
  return buildUnlockedItemsFromCatalog(filtered);
}

const PLURAL_KEY_MAP = {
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

function getAllItemsGrouped() {
  const catalog = loadCatalog();
  const unlocked = buildUnlockedItemsFromCatalog(catalog);
  const grouped = {};
  const inventoryByCategory = {};

  for (const item of unlocked) {
    if (!grouped[item.category]) grouped[item.category] = [];
    grouped[item.category].push(item);

    const pluralKey = PLURAL_KEY_MAP[item.category] || item.category;
    if (!inventoryByCategory[pluralKey]) inventoryByCategory[pluralKey] = [];
    inventoryByCategory[pluralKey].push({
      id: item.itemId,
      itemId: item.itemId,
      shortCode: item.itemId,
      name: item.name,
      category: item.category,
      quantity: item.quantity,
      amount: item.quantity,
      owned: true,
      unlocked: true,
      isFree: true
    });
  }

  // Combine active + passive perks under `perks` so Customize -> PERK loads all of them
  inventoryByCategory.perks = [
    ...(inventoryByCategory.perkActive || []),
    ...(inventoryByCategory.perkPassive || [])
  ];

  return {
    unlockAll: isFreeAllEnabled(),
    price: 0,
    totalCount: unlocked.length,
    categories: Object.keys(grouped).sort(),
    grouped,
    inventoryByCategory,
    items: unlocked
  };
}

// Lightweight, cached default player inventory for the login/authen response
// so client widgets see every unlocked item immediately (~70 KB of short codes).
function getDefaultPlayerInventory() {
  const catalog = loadCatalog();
  if (_cachedDefaults && _cachedDefaults.catalog === catalog) {
    return _cachedDefaults.value;
  }

  const grouped = {};
  for (const item of catalog) {
    const key = PLURAL_KEY_MAP[item.category] || item.category;
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(item.itemId);
  }
  grouped.perks = [...(grouped.perkActive || []), ...(grouped.perkPassive || [])];

  const value = {
    unlockAll: isFreeAllEnabled(),
    price: 0,
    totalCount: catalog.length,
    items: catalog.map((i) => i.itemId),
    ...grouped
  };
  _cachedDefaults = { catalog, value };
  return value;
}

async function getPlayerInventory(playerId) {
  const cleanPlayerId = String(playerId).trim();
  const catalog = loadCatalog();
  const freeAll = isFreeAllEnabled();

  if (freeAll) {
    return {
      playerId: cleanPlayerId,
      unlockAll: true,
      price: 0,
      count: catalog.length,
      items: buildUnlockedItemsFromCatalog(catalog)
    };
  }

  if (!getDBStatus().connected) {
    return {
      playerId: cleanPlayerId,
      unlockAll: false,
      count: 0,
      items: []
    };
  }

  const doc = await PlayerInventory.findOne({ playerId: cleanPlayerId }).lean();
  const items = doc ? doc.items : [];
  return {
    playerId: cleanPlayerId,
    unlockAll: Boolean(doc && doc.unlockAll),
    count: items.length,
    items
  };
}

async function unlockAllItemsInDB(playerId) {
  const cleanPlayerId = String(playerId).trim();
  const catalog = loadCatalog();
  const items = buildUnlockedItemsFromCatalog(catalog).map(({ itemId, category, quantity }) => ({
    itemId,
    category,
    quantity,
    unlocked: true,
    pricePaid: 0
  }));

  const doc = await PlayerInventory.findOneAndUpdate(
    { playerId: cleanPlayerId },
    {
      $set: {
        playerId: cleanPlayerId,
        unlockAll: true,
        items
      }
    },
    { new: true, upsert: true }
  ).lean();

  return {
    playerId: doc.playerId,
    unlockAll: doc.unlockAll,
    price: 0,
    count: doc.items.length,
    items: doc.items
  };
}

module.exports = {
  isFreeAllEnabled,
  loadCatalog,
  getItemsByCategory,
  getAllItemsGrouped,
  getDefaultPlayerInventory,
  getPlayerInventory,
  unlockAllItemsInDB
};
