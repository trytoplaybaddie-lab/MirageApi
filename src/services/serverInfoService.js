const ServerInfo = require('../models/ServerInfo');

async function listServerInfo({ region, status } = {}) {
  const filter = {};
  if (region) filter.region = String(region).trim();
  if (status) filter.status = String(status).trim();

  return ServerInfo.find(filter).sort({ serverId: 1 }).lean();
}

async function getServerInfoById(serverId) {
  return ServerInfo.findOne({ serverId: String(serverId).trim() }).lean();
}

async function upsertServerInfo(payload) {
  const {
    serverId,
    name,
    region,
    status,
    host,
    port,
    version,
    maxPlayers,
    currentPlayers,
    metadata
  } = payload;

  return ServerInfo.findOneAndUpdate(
    { serverId: String(serverId).trim() },
    {
      $set: {
        serverId: String(serverId).trim(),
        name: String(name).trim(),
        ...(region !== undefined && { region }),
        ...(status !== undefined && { status }),
        ...(host !== undefined && { host }),
        ...(port !== undefined && { port }),
        ...(version !== undefined && { version }),
        ...(maxPlayers !== undefined && { maxPlayers }),
        ...(currentPlayers !== undefined && { currentPlayers }),
        ...(metadata !== undefined && { metadata })
      }
    },
    { new: true, upsert: true, runValidators: true }
  ).lean();
}

async function deleteServerInfoById(serverId) {
  return ServerInfo.findOneAndDelete({ serverId: String(serverId).trim() }).lean();
}

module.exports = {
  listServerInfo,
  getServerInfoById,
  upsertServerInfo,
  deleteServerInfoById
};
