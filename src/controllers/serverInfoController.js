const serverInfoService = require('../services/serverInfoService');
const { getCachedServerInfoDoc, updateBroadcast } = require('../services/broadcastCache');
const { sendSuccess, sendError } = require('../utils/response');

async function getBroadcast(_req, res, next) {
  try {
    const doc = await getCachedServerInfoDoc();
    return sendSuccess(res, {
      text: doc && doc.AnnouncementOnline !== undefined ? String(doc.AnnouncementOnline) : 'ยินดีต้อนรับเข้าสู่Mirage! หากพบเจอปัญหาอะไรสามารถแจ้งได้ในดิสคอส! Welcome to Mirage! If you run into any issues, feel free to let us know on Discord!',
      version: (doc && doc.AnnouncementVersion) || '1.0.1',
      activePopUp: doc && doc.ActivePopUp !== undefined ? Boolean(doc.ActivePopUp) : true
    });
  } catch (err) {
    next(err);
  }
}

async function setBroadcast(req, res, next) {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const text = body.text !== undefined ? body.text : body.AnnouncementOnline;
    if (text === undefined) {
      return sendError(res, 'text (or AnnouncementOnline) is required.', 400);
    }
    const updated = await updateBroadcast({
      text,
      version: body.version ?? body.AnnouncementVersion,
      activePopUp: body.activePopUp ?? body.ActivePopUp
    });
    return sendSuccess(res, {
      text: updated.AnnouncementOnline,
      version: updated.AnnouncementVersion,
      activePopUp: updated.ActivePopUp
    });
  } catch (err) {
    next(err);
  }
}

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

module.exports = { getBroadcast, setBroadcast, getAll, getOne, upsert, remove };
