const { getDBStatus } = require('./config/db');

function healthCheck(_req, res) {
  const mem = process.memoryUsage();
  const db = getDBStatus();

  return res.status(200).json({
    status: 'ok',
    service: 'mirage-api',
    db,
    memoryMB: {
      rss: Math.round(mem.rss / (1024 * 1024)),
      heapUsed: Math.round(mem.heapUsed / (1024 * 1024)),
      heapTotal: Math.round(mem.heapTotal / (1024 * 1024))
    },
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
}

module.exports = { healthCheck };
