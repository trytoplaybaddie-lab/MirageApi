const express = require('express');
const controller = require('../controllers/matchmakingController');
const { requireAdminKey, requireDB } = require('../middleware/authMiddleware');

const router = express.Router();

// Queue endpoints
router.post('/queue', requireDB, controller.joinQueue);
router.get('/status/:ticketId', requireDB, controller.getTicketStatus);
router.delete('/queue/:ticketId', requireDB, controller.cancelQueue);

// Match endpoints
router.get('/matches', requireDB, controller.listMatches);
router.get('/matches/:matchId', requireDB, controller.getMatch);
router.patch('/matches/:matchId/status', requireAdminKey, requireDB, controller.updateMatchStatus);

module.exports = router;
