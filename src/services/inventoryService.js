const fs = require('fs');
const path = require('path');
const PlayerInventory = require('../models/PlayerInventory');
const { getDBStatus } = require('../config/db');

const INVENTORY_DIR = path.join(__dirname, '..', '..', 'data', 'static', 'inventory');
const CATALOG_PATH = path.join(INVENTORY_DIR, 'catalog.json');
const EXAMPLE_CATALOG_PATH = path.join(INVENTORY_DIR, 'catalog.example.json');

function isFreeAllEnabled() {
  return process.env.FREE_ALL_ITEMS !== 'false';
}

function loadCatalog() {
  const filePath = fs.existsSync(CATALOG_PATH) ? CATALOG_PATH : EXAMPLE_CATALOG_PATH;
  if (!fs.existsSync(filePath)) {
    return [];
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (err) {
    console.error('[Inventory] Failed to load catalog:', err.message);
    return [];
  }
}

function buildUnlockedItemsFromCatalog(catalog) {
  const defaultConsumableQty = Number.parseInt(process.env.FREE_CONSUMABLE_QUANTITY || '999', 10);
  const safeQty = Number.isNaN(defaultConsumableQty) || defaultConsumableQty < 1 ? 999 : defaultConsumableQty;

  return catalog.map((item) => ({
    itemId: item.itemId,
    category: item.category || 'item',
    name: item.name || item.itemId,
    role: item.role || 'any',
    quantity: item.category === 'consumable' ? item.defaultQuantity || safeQty : 1,
    unlocked: true,
    pricePaid: 0
  }));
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

function getAllItemsGrouped() {
  const catalog = loadCatalog();
  const unlocked = buildUnlockedItemsFromCatalog(catalog);
  const grouped = {
    character: [],
    skin: [],
    perk: [],
    consumable: [],
    other: []
  };

  for (const item of unlocked) {
    if (Object.prototype.hasOwnProperty.call(grouped, item.category)) {
      grouped[item.category].push(item);
    } else {
      grouped.other.push(item);
    }
  }

  return {
    unlockAll: isFreeAllEnabled(),
    price: 0,
    totalCount: unlocked.length,
    grouped,
    items: unlocked
  };
}

module.exports = {
  isFreeAllEnabled,
  loadCatalog,
  getAllItemsGrouped,
  getPlayerInventory,
  unlockAllItemsInDB
};
