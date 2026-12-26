const express = require('express');
const controller = require('../controllers/matchmakingController');
const { requireAdminKey, requireDB } = require('../middleware/authMiddleware');

const router = express.Router();

// Static metadata
router.get('/maps', controller.getMaps);
router.get('/regions', controller.getRegions);

// Queue endpoints (4v1 quickplay/ranked + 4v4)
router.post('/queue', requireDB, controller.joinQueue);
router.post('/4v4/queue', requireDB, controller.join4v4Queue);
router.get('/status/:ticketId', requireDB, controller.getTicketStatus);
router.delete('/queue/:ticketId', requireDB, controller.cancelQueue);

// Match endpoints
router.get('/matches', requireDB, controller.listMatches);
router.get('/matches/:matchId', requireDB, controller.getMatch);
router.patch('/matches/:matchId/status', requireAdminKey, requireDB, controller.updateMatchStatus);

module.exports = router;
