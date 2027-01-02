const mongoose = require('mongoose');

const redeemCodeSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true
    },
    description: {
      type: String,
      default: '',
      trim: true
    },
    rewards: {
      coin: { type: Number, default: 0 },
      amethyst: { type: Number, default: 0 },
      amulet: { type: Number, default: 0 },
      lootBoxAmount: { type: Number, default: 0 },
      bulletAmount: { type: Number, default: 0 },
      exp: { type: Number, default: 0 },
      items: {
        type: [mongoose.Schema.Types.Mixed],
        default: []
      }
    },
    maxUses: {
      type: Number,
      default: 0 // 0 = unlimited total uses (still 1 per player)
    },
    usedCount: {
      type: Number,
      default: 0
    },
    usedBy: {
      type: [String],
      default: []
    },
    isActive: {
      type: Boolean,
      default: true
    },
    expiresAt: {
      type: Date,
      default: null
    }
  },
  {
    collection: 'redeemcodes',
    timestamps: true
  }
);

module.exports = mongoose.model('RedeemCode', redeemCodeSchema);
