const mongoose = require('mongoose');

const playerSchema = new mongoose.Schema(
  {
    playerId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    steamId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    username: {
      type: String,
      default: '',
      trim: true
    },
    displayName: {
      type: String,
      default: '',
      trim: true
    },
    characterSlot: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    profile: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    stickers: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    sessionToken: {
      type: String,
      default: null,
      index: true
    },
    sessionExpiresAt: {
      type: Date,
      default: null
    }
  },
  {
    collection: 'players',
    timestamps: true
  }
);

module.exports = mongoose.model('Player', playerSchema);
