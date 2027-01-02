const zlib = require('zlib');
const crypto = require('crypto');
const { sendError } = require('../utils/response');

// Lightweight zero-dependency per-IP rate limiter to protect Render free-tier CPU/RAM
const _rateBuckets = new Map();
const RATE_WINDOW_MS = 60 * 1000;
const RATE_MAX_REQUESTS = Number.parseInt(process.env.RATE_LIMIT_PER_MIN || '240', 10);

const _cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [ip, entry] of _rateBuckets.entries()) {
    if (now > entry.resetAt) _rateBuckets.delete(ip);
  }
}, 60 * 1000);
if (_cleanupTimer.unref) _cleanupTimer.unref();

function rateLimiter(req, res, next) {
  if (req.path === '/health') return next();
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
  const now = Date.now();
  let bucket = _rateBuckets.get(ip);
  if (!bucket || now > bucket.resetAt) {
    bucket = { count: 0, resetAt: now + RATE_WINDOW_MS };
    _rateBuckets.set(ip, bucket);
  }
  bucket.count += 1;
  if (bucket.count > RATE_MAX_REQUESTS) {
    res.setHeader('Retry-After', Math.ceil((bucket.resetAt - now) / 1000));
    return sendError(res, 'Too many requests, please slow down.', 429);
  }
  return next();
}

// Zero-dependency gzip compression for JSON payloads >= 1 KB
// Cuts outbound Render bandwidth by ~80-90% for /store/list, /item/listall, /inventory/getAll
function gzipJsonResponse(req, res, next) {
  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  if (!acceptEncoding.includes('gzip')) return next();

  const originalSend = res.send.bind(res);
  res.send = function compressedSend(body) {
    if (res.headersSent || res.getHeader('Content-Encoding')) {
      return originalSend(body);
    }
    const ct = String(res.getHeader('Content-Type') || '');
    const isJsonLike = ct.includes('application/json') || ct.includes('text/');
    if (!isJsonLike || !body) {
      return originalSend(body);
    }
    const buf = Buffer.isBuffer(body)
      ? body
      : (typeof body === 'string' ? Buffer.from(body, 'utf8') : null);
    if (!buf || buf.length < 1024) {
      return originalSend(body);
    }
    zlib.gzip(buf, { level: zlib.constants.Z_BEST_SPEED }, (err, compressed) => {
      if (err) return originalSend(body);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', compressed.length);
      return originalSend(compressed);
    });
    return res;
  };
  return next();
}

// Helper for serving pre-serialized JSON with ETag / 304 Not Modified
function sendCachedJson(req, res, jsonString, maxAgeSec = 120) {
  const etag = `"${crypto.createHash('sha1').update(jsonString).digest('hex').slice(0, 16)}"`;
  res.setHeader('ETag', etag);
  res.setHeader('Cache-Control', `public, max-age=${maxAgeSec}`);
  if (req.headers['if-none-match'] === etag) {
    return res.status(304).end();
  }
  return res.status(200).type('application/json').send(jsonString);
}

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

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  // Handle malformed JSON payloads cleanly instead of returning HTTP 500
  if (err && err.type === 'entity.parse.failed') {
    console.warn(`[400] Invalid JSON on ${req.method} ${req.originalUrl}`);
    return sendError(res, 'Invalid JSON body', 400);
  }

  if (err && err.type === 'entity.too.large') {
    console.warn(`[413] Payload too large on ${req.method} ${req.originalUrl}`);
    return sendError(res, 'Payload too large', 413);
  }

  const statusCode = err?.statusCode || err?.status || 500;
  console.error(`[ERROR ${statusCode}] ${req.method} ${req.originalUrl}:`, err?.message || err);
  return sendError(res, statusCode >= 500 ? 'Internal server error' : (err?.message || 'Request failed'), statusCode);
}

module.exports = {
  rateLimiter,
  gzipJsonResponse,
  sendCachedJson,
  requestLogger,
  notFoundHandler,
  errorHandler
};
