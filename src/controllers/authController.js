const authService = require('../services/authService');
const { sendSuccess } = require('../utils/response');

async function login(req, res, next) {
  try {
    const result = await authService.loginStarter(req.body || {}, req.headers || {});
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

module.exports = { login };
