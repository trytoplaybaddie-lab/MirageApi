const express = require('express');
const controller = require('../controllers/serverInfoController');
const { requireAdminKey, requireDB } = require('../middleware/authMiddleware');

const router = express.Router();

// Live in-game scrolling broadcast management
router.get('/broadcast', controller.getBroadcast);
router.post('/broadcast', requireAdminKey, requireDB, controller.setBroadcast);
router.put('/broadcast', requireAdminKey, requireDB, controller.setBroadcast);

router.get('/', requireDB, controller.getAll);
router.get('/:serverId', requireDB, controller.getOne);
router.post('/', requireAdminKey, requireDB, controller.upsert);
router.delete('/:serverId', requireAdminKey, requireDB, controller.remove);

module.exports = router;
