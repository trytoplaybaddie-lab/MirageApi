const matchmakingService = require('../services/matchmakingService');
const { sendSuccess, sendError } = require('../utils/response');

const VALID_ROLES = ['survivor', 'hunter'];
const VALID_MODES = ['quickplay', 'ranked', 'custom'];
const VALID_MATCH_STATUSES = ['ready', 'in_progress', 'ended', 'cancelled'];

async function joinQueue(req, res, next) {
  try {
    const { playerId, username, role, mode = 'quickplay', region = 'SEA' } = req.body || {};

    if (!playerId) {
      return sendError(res, 'playerId is required.', 400);
    }
    if (!role || !VALID_ROLES.includes(role)) {
      return sendError(res, `role must be one of: ${VALID_ROLES.join(', ')}.`, 400);
    }
    if (!VALID_MODES.includes(mode)) {
      return sendError(res, `mode must be one of: ${VALID_MODES.join(', ')}.`, 400);
    }

    const result = await matchmakingService.joinQueue({
      playerId,
      username,
      role,
      mode,
      region
    });

    return sendSuccess(res, result, result.match ? 200 : 202);
  } catch (err) {
    next(err);
  }
}

async function getTicketStatus(req, res, next) {
  try {
    const result = await matchmakingService.getTicketStatus(req.params.ticketId);
    if (!result) {
      return sendError(res, 'Matchmaking ticket not found.', 404);
    }
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

async function cancelQueue(req, res, next) {
  try {
    const ticket = await matchmakingService.cancelQueue(req.params.ticketId);
    if (!ticket) {
      return sendError(res, 'Queued ticket not found (may already be matched or cancelled).', 404);
    }
    return sendSuccess(res, ticket);
  } catch (err) {
    next(err);
  }
}

async function listMatches(req, res, next) {
  try {
    const matches = await matchmakingService.listMatches({
      status: req.query.status,
      region: req.query.region,
      limit: req.query.limit
    });
    return sendSuccess(res, matches, 200, { count: matches.length });
  } catch (err) {
    next(err);
  }
}

async function getMatch(req, res, next) {
  try {
    const match = await matchmakingService.getMatchById(req.params.matchId);
    if (!match) {
      return sendError(res, 'Match not found.', 404);
    }
    return sendSuccess(res, match);
  } catch (err) {
    next(err);
  }
}

async function updateMatchStatus(req, res, next) {
  try {
    const { status } = req.body || {};
    if (!status || !VALID_MATCH_STATUSES.includes(status)) {
      return sendError(res, `status must be one of: ${VALID_MATCH_STATUSES.join(', ')}.`, 400);
    }
    const updated = await matchmakingService.updateMatchStatus(req.params.matchId, status);
    if (!updated) {
      return sendError(res, 'Match not found.', 404);
    }
    return sendSuccess(res, updated);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  joinQueue,
  getTicketStatus,
  cancelQueue,
  listMatches,
  getMatch,
  updateMatchStatus
};
