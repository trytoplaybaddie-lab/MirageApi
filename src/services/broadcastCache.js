const ServerInfo = require('../models/ServerInfo');
const { getDBStatus } = require('../config/db');

const CACHE_TTL_MS = 60 * 1000; // 60s in-memory cache to avoid hammering MongoDB on Render
let _cachedDoc = null;
let _cachedAt = 0;

function invalidateServerInfoCache() {
  _cachedDoc = null;
  _cachedAt = 0;
}

async function getCachedServerInfoDoc() {
  const now = Date.now();
  if (_cachedDoc && now - _cachedAt < CACHE_TTL_MS) {
    return _cachedDoc;
  }
  if (!getDBStatus().connected) {
    return _cachedDoc; // return stale if available, else null
  }
  try {
    const doc = await ServerInfo.findOne().lean();
    _cachedDoc = doc || null;
    _cachedAt = now;
    return _cachedDoc;
  } catch {
    return _cachedDoc;
  }
}

async function updateBroadcast({ text, version, activePopUp } = {}) {
  const update = {};
  if (text !== undefined) update.AnnouncementOnline = String(text).trim();
  if (version !== undefined) update.AnnouncementVersion = String(version).trim();
  else update.AnnouncementVersion = String(Date.now()); // auto-bump so game clients re-display banner
  if (activePopUp !== undefined) update.ActivePopUp = Boolean(activePopUp);

  const existing = await ServerInfo.findOne().lean();
  const filter = existing ? { _id: existing._id } : {};
  const updated = await ServerInfo.findOneAndUpdate(
    filter,
    { $set: update },
    { new: true, upsert: true }
  ).lean();

  invalidateServerInfoCache();
  return updated;
}

module.exports = {
  getCachedServerInfoDoc,
  invalidateServerInfoCache,
  updateBroadcast
};
