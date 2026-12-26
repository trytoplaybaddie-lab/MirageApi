const mongoose = require('mongoose');

const ownedItemSchema = new mongoose.Schema(
  {
    itemId: { type: String, required: true, trim: true },
    category: { type: String, default: 'item' },
    quantity: { type: Number, default: 1 },
    unlocked: { type: Boolean, default: true },
    pricePaid: { type: Number, default: 0 }
  },
  { _id: false }
);

const playerInventorySchema = new mongoose.Schema(
  {
    playerId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    unlockAll: {
      type: Boolean,
      default: true
    },
    items: {
      type: [ownedItemSchema],
      default: []
    }
  },
  {
    collection: 'player_inventories',
    timestamps: true
  }
);

module.exports = mongoose.model('PlayerInventory', playerInventorySchema);
