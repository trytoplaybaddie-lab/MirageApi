const express = require('express');
const controller = require('../controllers/inventoryController');
const { requireDB } = require('../middleware/authMiddleware');

const router = express.Router();

// View full item catalog (reads data/static/inventory/catalog.json or catalog.example.json)
router.get('/catalog', controller.getCatalog);

// Get all items unlocked for free (flat + grouped by category)
router.get('/getall', controller.getAll);

// Get player inventory (returns all items unlocked for free when FREE_ALL_ITEMS=true)
router.get('/:playerId', controller.getPlayerInventory);

// Persist all free items into MongoDB for a player
router.post('/:playerId/unlock-all', requireDB, controller.unlockAllForPlayer);

module.exports = router;
