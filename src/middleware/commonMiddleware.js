const { sendError } = require('../utils/response');

function requestLogger(req, _res, next) {
  if (process.env.LOG_REQUESTS !== 'false') {
    const bodyKeys =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? Object.keys(req.body)
        : [];
    const keyHint = bodyKeys.length > 0 ? ` | keys=[${bodyKeys.join(',')}]` : '';
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.originalUrl}${keyHint}`);
  }
  next();
}

function notFoundHandler(req, res) {
  console.warn(`[404] Unhandled route: ${req.method} ${req.originalUrl}`);
  return sendError(res, 'Route not found', 404, {
    method: req.method,
    path: req.originalUrl
  });
}

function errorHandler(err, _req, res, _next) {
  console.error('[ERROR]', err.message);
  return sendError(res, err.message || 'Internal server error', err.statusCode || 500);
}

module.exports = { requestLogger, notFoundHandler, errorHandler };
