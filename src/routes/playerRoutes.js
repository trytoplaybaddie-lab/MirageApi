const express = require('express');
const controller = require('../controllers/playerController');
const { requireSessionToken } = require('../middleware/authMiddleware');

const router = express.Router();

// All player endpoints validate session_token and resolve player by steamId
router.use(requireSessionToken);

router.get('/me', controller.getMe);

router.put('/character-slot', controller.updateCharacterSlot);
router.post('/character-slot', controller.updateCharacterSlot);

router.put('/profile', controller.updateProfile);
router.post('/profile', controller.updateProfile);

router.put('/stickers', controller.updateStickers);
router.post('/stickers', controller.updateStickers);

module.exports = router;
