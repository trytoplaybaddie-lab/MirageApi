const fs = require('fs');
const path = require('path');

const INVENTORY_DIR = path.join(__dirname, '..', '..', 'data', 'static', 'inventory');
const BUNDLE_PATH = path.join(INVENTORY_DIR, 'inventory-bundle.json');
const CATALOG_PATH = path.join(INVENTORY_DIR, 'catalog.json');
const DEFAULT_SKINS_PATH = path.join(INVENTORY_DIR, 'default-skins.json');

let _cachedCatalogMtime = 0;
let _cachedArrays = null;
let _cachedMaps = null;
let _cachedDefaultSkins = null;

function loadDefaultSkins() {
  if (_cachedDefaultSkins) return _cachedDefaultSkins;
  try {
    if (fs.existsSync(DEFAULT_SKINS_PATH)) {
      _cachedDefaultSkins = JSON.parse(fs.readFileSync(DEFAULT_SKINS_PATH, 'utf8'));
      return _cachedDefaultSkins;
    }
  } catch (err) {
    console.warn('[inventoryall] Failed to load default-skins.json:', err.message);
  }
  _cachedDefaultSkins = {};
  return _cachedDefaultSkins;
}

function getDefaultConsumableQty() {
  const qty = Number.parseInt(process.env.FREE_CONSUMABLE_QUANTITY || '999', 10);
  return Number.isNaN(qty) || qty < 1 ? 999 : qty;
}

function toOwnershipMap(ids, qty = 1) {
  const map = {};
  for (const id of ids) {
    map[id] = qty;
  }
  return map;
}

/**
 * Classifies an item ID from Mirage's own catalog.json into the 14 game categories:
 * characters, skins, perks, profiles, stickers, heads, backs, costumes (K_Cosmetic),
 * cosmeticconsume (S_Cosmetic), rituals, bundles, poses, effects (SummonEffect), items.
 */
function classifyCategory(item) {
  const id = String(item.id || item.itemId || '');
  const cat = String(item.c || item.category || '').toLowerCase();

  switch (cat) {
    case 'character': return 'characters';
    case 'skin': return 'skins';
    case 'perk_active':
    case 'perk_passive': return 'perks';
    case 'profile': return 'profiles';
    case 'sticker': return 'stickers';
    case 'head': return 'heads';
    case 'back': return 'backs';
    case 'bundle': return 'bundles';
    case 'pose': return 'poses';
    case 'effect': return 'effects';
    case 'emote': return 'emotes';
    case 'ritual': return 'rituals';
    case 'costume': return 'costumes';
    case 'cosmetic':
      // Distinguish consumable cosmetics (S_Cosmetic) vs warden/visitor weapon/acc cosmetics (K_Cosmetic)
      if (
        id.startsWith('Item_') ||
        id.startsWith('HolyRice_') ||
        id.startsWith('HolyWater_') ||
        id.startsWith('Holywater_') ||
        id.startsWith('EnergyDrink_') ||
        id.startsWith('SacredThread_') ||
        id.startsWith('Syringe_')
      ) {
        return 'cosmeticconsume';
      }
      return 'costumes';
    case 'consumable':
    case 'offering':
    case 'talisman':
    case 'curserelic':
      if (id.startsWith('Ritual_') || id.startsWith('Item_Ritual') || id.startsWith('Item_Sacrifice')) {
        return 'rituals';
      }
      return 'items';
    default:
      if (id.startsWith('FX_Warden_Transform_')) return 'effects';
      if (id.startsWith('Pose_')) return 'poses';
      if (id.startsWith('Bundle_')) return 'bundles';
      return 'items';
  }
}

function rebuildCacheIfNeeded() {
  const sourcePath = fs.existsSync(BUNDLE_PATH) ? BUNDLE_PATH : CATALOG_PATH;
  if (!fs.existsSync(sourcePath)) {
    _cachedArrays = {
      devAccount: false,
      characters: [],
      skins: [],
      perks: [],
      profiles: ['Profile_Default'],
      stickers: [],
      heads: [],
      backs: [],
      costumes: [],
      rituals: [],
      cosmeticconsume: [],
      bundles: [],
      poses: [],
      effects: [],
      emotes: [],
      items: [],
      itemCounts: []
    };
    _cachedMaps = {};
    return;
  }

  const stat = fs.statSync(sourcePath);
  if (_cachedArrays && stat.mtimeMs === _cachedCatalogMtime) {
    return;
  }

  const parsed = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
  const defaultSkins = loadDefaultSkins();
  const defaultQty = getDefaultConsumableQty();

  const seen = {
    characters: new Set(),
    skins: new Set(),
    perks: new Set(),
    profiles: new Set(['Profile_Default']),
    stickers: new Set(),
    heads: new Set(),
    backs: new Set(),
    costumes: new Set(),
    rituals: new Set(),
    cosmeticconsume: new Set(),
    bundles: new Set(),
    poses: new Set(),
    effects: new Set(),
    emotes: new Set(),
    items: new Set()
  };

  if (parsed && parsed.categories && typeof parsed.categories === 'object') {
    for (const [bucket, list] of Object.entries(parsed.categories)) {
      if (!seen[bucket] || !Array.isArray(list)) continue;
      for (const id of list) {
        if (id) seen[bucket].add(String(id).trim());
      }
    }
  } else {
    const catalog = Array.isArray(parsed) ? parsed : [];
    for (const entry of catalog) {
      const id = String(entry.id || entry.itemId || '').trim();
      if (!id) continue;
      const bucket = classifyCategory(entry);
      if (seen[bucket]) {
        seen[bucket].add(id);
      }
    }
  }

  // Ensure every character's default skin (from Mirage storage) is included in `skins`
  for (const skinId of Object.values(defaultSkins)) {
    if (skinId) seen.skins.add(String(skinId));
  }

  const arrays = {
    devAccount: false,
    characters: [...seen.characters],
    skins: [...seen.skins],
    perks: [...seen.perks],
    profiles: [...seen.profiles],
    stickers: [...seen.stickers],
    heads: [...seen.heads],
    backs: [...seen.backs],
    costumes: [...seen.costumes],
    rituals: [...seen.rituals],
    cosmeticconsume: [...seen.cosmeticconsume],
    bundles: [...seen.bundles],
    poses: [...seen.poses],
    effects: [...seen.effects],
    emotes: [...seen.emotes],
    items: [...seen.items]
  };
  arrays.itemCounts = arrays.items.map(() => defaultQty);

  _cachedArrays = arrays;
  _cachedMaps = {
    characters: toOwnershipMap(arrays.characters, 1),
    skins: toOwnershipMap(arrays.skins, 1),
    perks: toOwnershipMap(arrays.perks, 1),
    profiles: toOwnershipMap(arrays.profiles, 1),
    stickers: toOwnershipMap(arrays.stickers, 1),
    heads: toOwnershipMap(arrays.heads, 1),
    backs: toOwnershipMap(arrays.backs, 1),
    costumes: toOwnershipMap(arrays.costumes, 1),
    rituals: toOwnershipMap(arrays.rituals, defaultQty),
    cosmeticconsume: toOwnershipMap(arrays.cosmeticconsume, 1),
    bundles: toOwnershipMap(arrays.bundles, 1),
    poses: toOwnershipMap(arrays.poses, 1),
    effects: toOwnershipMap(arrays.effects, 1),
    emotes: toOwnershipMap(arrays.emotes, 1),
    items: toOwnershipMap(arrays.items, defaultQty)
  };
  _cachedCatalogMtime = stat.mtimeMs;
}

/**
 * Returns a fresh copy of all 14 inventory categories as string arrays + itemCounts.
 */
function getInventoryAll() {
  rebuildCacheIfNeeded();
  return {
    devAccount: false,
    characters: [..._cachedArrays.characters],
    items: [..._cachedArrays.items],
    itemCounts: [..._cachedArrays.itemCounts],
    skins: [..._cachedArrays.skins],
    perks: [..._cachedArrays.perks],
    profiles: [..._cachedArrays.profiles],
    stickers: [..._cachedArrays.stickers],
    heads: [..._cachedArrays.heads],
    backs: [..._cachedArrays.backs],
    costumes: [..._cachedArrays.costumes],
    rituals: [..._cachedArrays.rituals],
    cosmeticconsume: [..._cachedArrays.cosmeticconsume],
    bundles: [..._cachedArrays.bundles],
    poses: [..._cachedArrays.poses],
    effects: [..._cachedArrays.effects],
    emotes: [..._cachedArrays.emotes]
  };
}

/**
 * Returns all 14 inventory categories as ownership maps `{ itemId: quantity }`.
 */
function getInventoryMaps() {
  rebuildCacheIfNeeded();
  return _cachedMaps;
}

/**
 * Returns counts per category for diagnostics.
 */
function getSummary() {
  rebuildCacheIfNeeded();
  return {
    characters: _cachedArrays.characters.length,
    skins: _cachedArrays.skins.length,
    perks: _cachedArrays.perks.length,
    profiles: _cachedArrays.profiles.length,
    stickers: _cachedArrays.stickers.length,
    heads: _cachedArrays.heads.length,
    backs: _cachedArrays.backs.length,
    costumes: _cachedArrays.costumes.length,
    rituals: _cachedArrays.rituals.length,
    cosmeticconsume: _cachedArrays.cosmeticconsume.length,
    bundles: _cachedArrays.bundles.length,
    poses: _cachedArrays.poses.length,
    effects: _cachedArrays.effects.length,
    emotes: _cachedArrays.emotes.length,
    items: _cachedArrays.items.length
  };
}

module.exports = {
  getInventoryAll,
  getInventoryMaps,
  getSummary,
  loadDefaultSkins
};
