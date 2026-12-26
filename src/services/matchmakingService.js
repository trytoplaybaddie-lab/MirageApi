const crypto = require('crypto');
const MatchTicket = require('../models/MatchTicket');
const MatchSession = require('../models/MatchSession');
const ServerInfo = require('../models/ServerInfo');

function getRequiredCounts() {
  const survivors = Number.parseInt(process.env.MATCH_SURVIVOR_COUNT || '4', 10);
  const hunters = Number.parseInt(process.env.MATCH_HUNTER_COUNT || '1', 10);
  return {
    survivors: Number.isNaN(survivors) || survivors < 0 ? 4 : survivors,
    hunters: Number.isNaN(hunters) || hunters < 0 ? 1 : hunters
  };
}

async function pickAvailableServer(region) {
  const server = await ServerInfo.findOne({ region, status: 'online' })
    .sort({ currentPlayers: 1, serverId: 1 })
    .lean();

  if (!server) {
    return { serverId: null, host: '', port: 7777 };
  }

  return {
    serverId: server.serverId,
    host: server.host,
    port: server.port
  };
}

async function tryCreateMatch(mode, region) {
  const required = getRequiredCounts();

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

  const selected = [...survivorTickets, ...hunterTickets];
  const ticketIds = selected.map((t) => t.ticketId);
  const matchId = `match_${crypto.randomBytes(6).toString('hex')}`;
  const server = await pickAvailableServer(region);

  const match = await MatchSession.create({
    matchId,
    mode,
    region,
    status: 'ready',
    server,
    players: selected.map((t) => ({
      playerId: t.playerId,
      username: t.username,
      role: t.role,
      ticketId: t.ticketId
    }))
  });

  await MatchTicket.updateMany(
    { ticketId: { $in: ticketIds } },
    { $set: { status: 'matched', matchId } }
  );

  return match.toObject();
}

async function joinQueue({ playerId, username = '', role, mode = 'quickplay', region = 'SEA' }) {
  // Reuse active queued ticket for the same player if one already exists
  const existing = await MatchTicket.findOne({
    playerId: String(playerId).trim(),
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
    playerId: String(playerId).trim(),
    username: String(username).trim(),
    role,
    mode,
    region: String(region).trim(),
    status: 'queued'
  });

  const match = await tryCreateMatch(mode, String(region).trim());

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

async function listMatches({ status, region, limit = 50 } = {}) {
  const filter = {};
  if (status) filter.status = String(status).trim();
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
  getRequiredCounts,
  joinQueue,
  getTicketStatus,
  cancelQueue,
  listMatches,
  getMatchById,
  updateMatchStatus
};
