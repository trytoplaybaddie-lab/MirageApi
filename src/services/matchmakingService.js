const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const MatchTicket = require('../models/MatchTicket');
const MatchSession = require('../models/MatchSession');
const ServerInfo = require('../models/ServerInfo');

const SURVIVE_DIR = path.join(__dirname, '..', '..', 'data', 'static', 'survive');

function loadJsonList(fileName, fallback) {
  try {
    const filePath = path.join(SURVIVE_DIR, fileName);
    if (!fs.existsSync(filePath)) return fallback;
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(data) && data.length > 0 ? data : fallback;
  } catch {
    return fallback;
  }
}

function getMaps() {
  return loadJsonList('maps.json', ['LV_Hospital', 'LV_University', 'LV_Castle', 'LV_ThaiHouse']);
}

function getRegions() {
  return loadJsonList('regions.json', ['Asia', 'Europe', 'US', 'SA']);
}

function pickRandomMap(mode) {
  const maps = getMaps().filter((m) => !m.startsWith('Tutorial_') && m !== 'LV_ReplayLoad');
  if (mode === '4v4' && maps.length === 0) return 'Tutorial_4v4_Gamemode_Base';
  if (maps.length === 0) return 'LV_Hospital';
  return maps[Math.floor(Math.random() * maps.length)];
}

function getRequiredCounts(mode = 'quickplay') {
  if (mode === '4v4') {
    const teamSize = Number.parseInt(process.env.MATCH_4V4_TEAM_SIZE || '4', 10);
    const safe = Number.isNaN(teamSize) || teamSize < 1 ? 4 : teamSize;
    return { mode: '4v4', teamA: safe, teamB: safe, total: safe * 2 };
  }
  const survivors = Number.parseInt(process.env.MATCH_SURVIVOR_COUNT || '4', 10);
  const hunters = Number.parseInt(process.env.MATCH_HUNTER_COUNT || '1', 10);
  const s = Number.isNaN(survivors) || survivors < 0 ? 4 : survivors;
  const h = Number.isNaN(hunters) || hunters < 0 ? 1 : hunters;
  return { mode, survivors: s, hunters: h, total: s + h };
}

async function pickAvailableServer(region) {
  const server = await ServerInfo.findOne({
    $or: [{ IsOnline: true }, { status: 'online' }],
    ...(region ? {} : {})
  })
    .sort({ currentPlayers: 1, serverId: 1 })
    .lean();

  if (!server) {
    return { serverId: 'default', host: '', port: 7777 };
  }

  return {
    serverId: server.serverId || 'default',
    host: server.host || '',
    port: server.port || 7777
  };
}

async function tryCreateMatch(mode, region) {
  const required = getRequiredCounts(mode);

  let selected = [];
  if (mode === '4v4') {
    const [teamATickets, teamBTickets] = await Promise.all([
      MatchTicket.find({ status: 'queued', mode: '4v4', region, role: { $in: ['team_a', 'survivor'] } })
        .sort({ createdAt: 1 })
        .limit(required.teamA)
        .lean(),
      MatchTicket.find({ status: 'queued', mode: '4v4', region, role: { $in: ['team_b', 'hunter'] } })
        .sort({ createdAt: 1 })
        .limit(required.teamB)
        .lean()
    ]);

    if (teamATickets.length < required.teamA || teamBTickets.length < required.teamB) {
      return null;
    }

    selected = [
      ...teamATickets.map((t) => ({ ...t, team: 'A' })),
      ...teamBTickets.map((t) => ({ ...t, team: 'B' }))
    ];
  } else {
    const [survivorTickets, hunterTickets] = await Promise.all([
      MatchTicket.find({ status: 'queued', mode, region, role: 'survivor' })
        .sort({ createdAt: 1 })
        .limit(required.survivors)
        .lean(),
      MatchTicket.find({ status: 'queued', mode, region, role: 'hunter' })
        .sort({ createdAt: 1 })
        .limit(required.hunters)
        .lean()
    ]);

    if (survivorTickets.length < required.survivors || hunterTickets.length < required.hunters) {
      return null;
    }

    selected = [
      ...survivorTickets.map((t) => ({ ...t, team: 'A' })),
      ...hunterTickets.map((t) => ({ ...t, team: 'B' }))
    ];
  }

  const ticketIds = selected.map((t) => t.ticketId);
  const matchId = `match_${crypto.randomBytes(6).toString('hex')}`;
  const server = await pickAvailableServer(region);
  const mapId = pickRandomMap(mode);

  const match = await MatchSession.create({
    matchId,
    mode,
    region,
    status: 'ready',
    mapId,
    server,
    players: selected.map((t) => ({
      playerId: t.playerId,
      username: t.username,
      role: t.role,
      team: t.team || 'A',
      ticketId: t.ticketId
    }))
  });

  await MatchTicket.updateMany(
    { ticketId: { $in: ticketIds } },
    { $set: { status: 'matched', matchId } }
  );

  return match.toObject();
}

async function joinQueue({ playerId, username = '', role, mode = 'quickplay', region = 'Asia' }) {
  const cleanPlayerId = String(playerId).trim();
  const cleanRegion = String(region).trim();

  const existing = await MatchTicket.findOne({
    playerId: cleanPlayerId,
    status: 'queued'
  }).lean();

  if (existing) {
    const matched = await tryCreateMatch(existing.mode, existing.region);
    return {
      ticket: matched
        ? { ...existing, status: 'matched', matchId: matched.matchId }
        : existing,
      match: matched,
      reused: true
    };
  }

  const ticketId = `tkt_${crypto.randomBytes(6).toString('hex')}`;
  const ticket = await MatchTicket.create({
    ticketId,
    playerId: cleanPlayerId,
    username: String(username).trim(),
    role,
    mode,
    region: cleanRegion,
    status: 'queued'
  });

  const match = await tryCreateMatch(mode, cleanRegion);

  return {
    ticket: match
      ? { ...ticket.toObject(), status: 'matched', matchId: match.matchId }
      : ticket.toObject(),
    match,
    reused: false
  };
}

async function getTicketStatus(ticketId) {
  const ticket = await MatchTicket.findOne({ ticketId: String(ticketId).trim() }).lean();
  if (!ticket) return null;

  let match = null;
  if (ticket.matchId) {
    match = await MatchSession.findOne({ matchId: ticket.matchId }).lean();
  }

  return { ticket, match };
}

async function cancelQueue(ticketId) {
  return MatchTicket.findOneAndUpdate(
    { ticketId: String(ticketId).trim(), status: 'queued' },
    { $set: { status: 'cancelled' } },
    { new: true }
  ).lean();
}

async function listMatches({ status, mode, region, limit = 50 } = {}) {
  const filter = {};
  if (status) filter.status = String(status).trim();
  if (mode) filter.mode = String(mode).trim();
  if (region) filter.region = String(region).trim();

  const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
  return MatchSession.find(filter).sort({ createdAt: -1 }).limit(safeLimit).lean();
}

async function getMatchById(matchId) {
  return MatchSession.findOne({ matchId: String(matchId).trim() }).lean();
}

async function updateMatchStatus(matchId, status) {
  return MatchSession.findOneAndUpdate(
    { matchId: String(matchId).trim() },
    { $set: { status } },
    { new: true, runValidators: true }
  ).lean();
}

module.exports = {
  getMaps,
  getRegions,
  getRequiredCounts,
  joinQueue,
  getTicketStatus,
  cancelQueue,
  listMatches,
  getMatchById,
  updateMatchStatus
};
