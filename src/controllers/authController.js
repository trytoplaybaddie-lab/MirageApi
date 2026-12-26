const authService = require('../services/authService');
const { sendSuccess, sendError } = require('../utils/response');

async function login(req, res, next) {
  try {
    const { username, steamId, steam_id } = req.body || {};
    const resolvedSteamId = steamId || steam_id;
    if (!username && !resolvedSteamId) {
      return sendError(res, 'username or steamId is required.', 400);
    }
    const result = await authService.loginStarter({
      username,
      steamId: resolvedSteamId
    });
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

module.exports = { login };
