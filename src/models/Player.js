const mongoose = require('mongoose');

/**
 * Player document schema matching the MongoDB `players` collection structure:
 * steamId, session_token, profile, coin, amethyst, amulet, characterSlot, role,
 * banStatus, playerRecord, stickerSlot, inventory, immortalData, isOnline,
 * lastOnline, auth, createdAt, updatedAt.
 */
const playerSchema = new mongoose.Schema(
  {
    playerId: {
      type: String,
      trim: true,
      index: true
    },
    steamId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    session_token: {
      type: String,
      default: null,
      index: true
    },
    sessionExpiresAt: {
      type: Date,
      default: null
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
    profile: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        name: '',
        avatar: '',
        frame: '',
        title: ''
      })
    },
    coin: {
      type: Number,
      default: 5000
    },
    amethyst: {
      type: Number,
      default: 5000
    },
    amulet: {
      type: Number,
      default: 5000
    },
    characterSlot: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        survivor: [],
        hunter: [],
        activeSurvivor: null,
        activeHunter: null
      })
    },
    role: {
      type: String,
      enum: ['survivor', 'hunter'],
      default: 'survivor'
    },
    banStatus: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        isBanned: false,
        reason: '',
        until: null,
        penaltyLevel: 0,
        warnings: 0,
        history: [],
        updatedAt: null,
        updatedBy: ''
      })
    },
    playerRecord: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        survivor: {},
        hunter: {}
      })
    },
    stickerSlot: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({
        survivor: [],
        hunter: []
      })
    },
    inventory: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({})
    },
    immortalData: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    isOnline: {
      type: Boolean,
      default: false
    },
    lastOnline: {
      type: Date,
      default: null
    },
    auth: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    }
  },
  {
    collection: 'players',
    timestamps: true,
    strict: false
  }
);

module.exports = mongoose.model('Player', playerSchema);
