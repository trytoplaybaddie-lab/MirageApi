const inventoryService = require('../services/inventoryService');
const { sendSuccess, sendError } = require('../utils/response');

function getCatalog(_req, res) {
  const catalog = inventoryService.loadCatalog();
  return sendSuccess(res, catalog, 200, {
    count: catalog.length,
    freeAllEnabled: inventoryService.isFreeAllEnabled()
  });
}

function getAll(_req, res) {
  const data = inventoryService.getAllItemsGrouped();
  return sendSuccess(res, data);
}

async function getPlayerInventory(req, res, next) {
  try {
    const { playerId } = req.params;
    if (!playerId) {
      return sendError(res, 'playerId is required.', 400);
    }
    const inventory = await inventoryService.getPlayerInventory(playerId);
    return sendSuccess(res, inventory);
  } catch (err) {
    next(err);
  }
}

async function unlockAllForPlayer(req, res, next) {
  try {
    const { playerId } = req.params;
    if (!playerId) {
      return sendError(res, 'playerId is required.', 400);
    }
    const inventory = await inventoryService.unlockAllItemsInDB(playerId);
    return sendSuccess(res, inventory);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  getCatalog,
  getAll,
  getPlayerInventory,
  unlockAllForPlayer
};
