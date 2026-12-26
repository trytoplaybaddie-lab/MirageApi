const serverInfoService = require('../services/serverInfoService');
const { sendSuccess, sendError } = require('../utils/response');

async function getAll(req, res, next) {
  try {
    const servers = await serverInfoService.listServerInfo({
      region: req.query.region,
      status: req.query.status
    });
    return sendSuccess(res, servers, 200, { count: servers.length });
  } catch (err) {
    next(err);
  }
}

async function getOne(req, res, next) {
  try {
    const server = await serverInfoService.getServerInfoById(req.params.serverId);
    if (!server) {
      return sendError(res, 'ServerInfo not found.', 404);
    }
    return sendSuccess(res, server);
  } catch (err) {
    next(err);
  }
}

async function upsert(req, res, next) {
  try {
    const { serverId, name } = req.body || {};
    if (!serverId || !name) {
      return sendError(res, 'Both serverId and name are required.', 400);
    }
    const updated = await serverInfoService.upsertServerInfo(req.body);
    return sendSuccess(res, updated);
  } catch (err) {
    err.statusCode = 400;
    next(err);
  }
}

async function remove(req, res, next) {
  try {
    const deleted = await serverInfoService.deleteServerInfoById(req.params.serverId);
    if (!deleted) {
      return sendError(res, 'ServerInfo not found.', 404);
    }
    return sendSuccess(res, deleted);
  } catch (err) {
    next(err);
  }
}

module.exports = { getAll, getOne, upsert, remove };
