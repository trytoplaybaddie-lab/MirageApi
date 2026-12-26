const { getDBStatus } = require('./config/db');

function healthCheck(_req, res) {
  return res.status(200).json({
    status: 'ok',
    service: 'mirage-api',
    db: getDBStatus(),
    uptime: Math.floor(process.uptime()),
    timestamp: new Date().toISOString()
  });
}

module.exports = { healthCheck };
