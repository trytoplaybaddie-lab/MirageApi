const crypto = require('crypto');
const Player = require('../models/Player');
const { getDBStatus } = require('../config/db');
const { isFreeAllEnabled, getPlayerInventory } = require('./inventoryService');

function getSessionTTLMs() {
  const hours = Number.parseFloat(process.env.SESSION_TTL_HOURS || '24');
  const safeHours = Number.isNaN(hours) || hours <= 0 ? 24 : hours;
  return safeHours * 60 * 60 * 1000;
}

/**
 * Login service:
 * Issues a session_token tied to steamId and persists the player + expiry in MongoDB.
 */
async function loginStarter({ username, steamId }) {
  const cleanSteamId = steamId
    ? String(steamId).trim()
    : `dev_steam_${Buffer.from(String(username)).toString('hex').slice(0, 12)}`;
  const cleanUsername = String(username || cleanSteamId).trim();
  const sessionToken = crypto.randomBytes(32).toString('hex');
  const sessionExpiresAt = new Date(Date.now() + getSessionTTLMs());

  let playerData = {
    playerId: `p_${cleanSteamId}`,
    steamId: cleanSteamId,
    username: cleanUsername,
    displayName: cleanUsername,
    characterSlot: {},
    profile: {},
    stickers: []
  };

  if (getDBStatus().connected) {
    const player = await Player.findOneAndUpdate(
      { steamId: cleanSteamId },
      {
        $set: {
          steamId: cleanSteamId,
          username: cleanUsername,
          sessionToken,
          sessionExpiresAt
        },
        $setOnInsert: {
          playerId: `p_${cleanSteamId}`,
          displayName: cleanUsername,
          characterSlot: {},
          profile: {},
          stickers: []
        }
      },
      { new: true, upsert: true }
    ).lean();

    playerData = {
      playerId: player.playerId,
      steamId: player.steamId,
      username: player.username,
      displayName: player.displayName,
      characterSlot: player.characterSlot,
      profile: player.profile,
      stickers: player.stickers
    };
  }

  const inventory = await getPlayerInventory(playerData.playerId);

  return {
    message: 'Login successful.',
    session_token: sessionToken,
    expiresAt: sessionExpiresAt.toISOString(),
    user: {
      ...playerData,
      unlockAllItems: isFreeAllEnabled()
    },
    inventorySummary: {
      unlockAll: inventory.unlockAll,
      count: inventory.count,
      price: 0
    }
  };
}

module.exports = { loginStarter };
