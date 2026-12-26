const playerService = require('../services/playerService');
const { sendSuccess, sendError } = require('../utils/response');

async function getMe(req, res, next) {
  try {
    const state = await playerService.getMyState(req.player);
    return sendSuccess(res, state);
  } catch (err) {
    next(err);
  }
}

async function updateCharacterSlot(req, res, next) {
  try {
    const { characterSlot } = req.body || {};
    if (characterSlot === undefined) {
      return sendError(res, 'characterSlot is required.', 400);
    }
    const updated = await playerService.updateCharacterSlot(req.player.steamId, characterSlot);
    return sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

async function updateProfile(req, res, next) {
  try {
    const { displayName, profile } = req.body || {};
    if (displayName === undefined && profile === undefined) {
      return sendError(res, 'Provide displayName or profile to update.', 400);
    }
    const updated = await playerService.updateProfile(req.player.steamId, {
      displayName,
      profile
    });
    return sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

async function updateStickers(req, res, next) {
  try {
    const { stickers } = req.body || {};
    if (!Array.isArray(stickers)) {
      return sendError(res, 'stickers must be an array.', 400);
    }
    const updated = await playerService.updateStickers(req.player.steamId, stickers);
    return sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getMe,
  updateCharacterSlot,
  updateProfile,
  updateStickers
};
