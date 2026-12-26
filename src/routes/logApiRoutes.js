const express = require('express');

const router = express.Router();

router.all(['/v1/check/penalty', '/v1/check/penally'], (_req, res) => res.json({ status: 1, penalized: false, data: { penalized: false } }));
router.all('/v1/add/matchlog', (_req, res) => res.json({ status: 1 }));
router.all('/v1/add/ingame', (_req, res) => res.json({ status: 1 }));
router.all('/v1/add/errorlog', (req, res) => {
  console.warn('[GAME ERRORLOG]', JSON.stringify(req.body || {}));
  return res.json({ status: 1 });
});
router.all('/v1/check/serverdetect', (_req, res) => res.json({ status: 1, detected: false }));
router.all('/v1/report', (_req, res) => res.json({ status: 1 }));
router.all('/v1/add/gachalog', (_req, res) => res.json({ status: 1 }));
router.all('/v1/add/transaction', (_req, res) => res.json({ status: 1 }));
router.all('/v1/add/storelog', (_req, res) => res.json({ status: 1 }));

module.exports = router;
