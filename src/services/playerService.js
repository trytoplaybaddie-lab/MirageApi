const Player = require('../models/Player');
const { getPlayerInventory } = require('./inventoryService');

function sanitizePlayer(playerDoc) {
  return {
    playerId: playerDoc.playerId,
    steamId: playerDoc.steamId,
    username: playerDoc.username,
    displayName: playerDoc.displayName,
    characterSlot: playerDoc.characterSlot,
    profile: playerDoc.profile,
    stickers: playerDoc.stickers,
    updatedAt: playerDoc.updatedAt
  };
}

async function getMyState(playerDoc) {
  const inventory = await getPlayerInventory(playerDoc.playerId);
  return {
    player: sanitizePlayer(playerDoc),
    inventory
  };
}

async function updateCharacterSlot(steamId, characterSlot) {
  const updated = await Player.findOneAndUpdate(
    { steamId },
    { $set: { characterSlot } },
    { new: true }
  ).lean();
  return updated ? sanitizePlayer(updated) : null;
}

async function updateProfile(steamId, { displayName, profile }) {
  const update = {};
  if (displayName !== undefined) update.displayName = String(displayName).trim();
  if (profile !== undefined) update.profile = profile;

  const updated = await Player.findOneAndUpdate(
    { steamId },
    { $set: update },
    { new: true }
  ).lean();
  return updated ? sanitizePlayer(updated) : null;
}

async function updateStickers(steamId, stickers) {
  const updated = await Player.findOneAndUpdate(
    { steamId },
    { $set: { stickers } },
    { new: true }
  ).lean();
  return updated ? sanitizePlayer(updated) : null;
}

module.exports = {
  sanitizePlayer,
  getMyState,
  updateCharacterSlot,
  updateProfile,
  updateStickers
};
