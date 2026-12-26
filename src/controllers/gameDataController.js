const fs = require('fs');
const path = require('path');
const { getDBStatus } = require('../config/db');
const serverInfoService = require('../services/serverInfoService');
const inventoryService = require('../services/inventoryService');
const matchmakingService = require('../services/matchmakingService');
const { sendSuccess } = require('../utils/response');

const STATIC_DIR = path.join(__dirname, '..', '..', 'data', 'static');
const STATIC_CATEGORIES = ['exprk', 'gacha', 'images', 'inventory', 'player', 'pots', 'store', 'survive'];

function listStaticFiles() {
  const result = {};
  for (const dir of STATIC_CATEGORIES) {
    const fullPath = path.join(STATIC_DIR, dir);
    if (!fs.existsSync(fullPath)) {
      result[dir] = [];
      continue;
    }
    try {
      result[dir] = fs.readdirSync(fullPath).filter((f) => !f.startsWith('.'));
    } catch {
      result[dir] = [];
    }
  }
  return result;
}

async function getAll(_req, res, next) {
  try {
    const dbStatus = getDBStatus();
    let serverinfo = [];
    if (dbStatus.connected) {
      serverinfo = await serverInfoService.listServerInfo();
    }

    const inventory = inventoryService.getAllItemsGrouped();
    const matchmakingConfig = matchmakingService.getRequiredCounts();
    const staticFiles = listStaticFiles();

    return sendSuccess(res, {
      dbConnected: dbStatus.connected,
      serverinfo,
      inventory,
      matchmaking: {
        required: matchmakingConfig
      },
      staticFiles
    });
  } catch (err) {
    next(err);
  }
}

module.exports = { getAll };
