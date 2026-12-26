const authService = require('../services/authService');
const { sendSuccess } = require('../utils/response');

async function login(req, res, next) {
  try {
    const result = await authService.loginStarter(req.body || {});
    return sendSuccess(res, result);
  } catch (err) {
    next(err);
  }
}

module.exports = { login };
