const express = require('express');
const redeemService = require('../services/redeemService');
const { requireAdminKey, requireDB } = require('../middleware/authMiddleware');
const { sendSuccess, sendError } = require('../utils/response');

const router = express.Router();

// Admin: list all redeem codes
router.get('/', requireAdminKey, requireDB, async (_req, res, next) => {
  try {
    const codes = await redeemService.listCodes();
    return sendSuccess(res, codes, 200, { count: codes.length });
  } catch (err) {
    next(err);
  }
});

// Admin: create or update a redeem code
router.post('/', requireAdminKey, requireDB, async (req, res, next) => {
  try {
    const saved = await redeemService.upsertCode(req.body || {});
    return sendSuccess(res, saved, 200);
  } catch (err) {
    next(err);
  }
});

// Admin: delete a redeem code
router.delete('/:code', requireAdminKey, requireDB, async (req, res, next) => {
  try {
    const deleted = await redeemService.deleteCode(req.params.code);
    if (!deleted) return sendError(res, 'Redeem code not found.', 404);
    return sendSuccess(res, deleted, 200);
  } catch (err) {
    next(err);
  }
});

module.exports = router;
