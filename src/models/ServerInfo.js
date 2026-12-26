const mongoose = require('mongoose');

/**
 * Schema for storing serverinfo in MongoDB.
 * Uses strict: false on metadata so extra game-specific fields from FModel
 * (e.g. region, maintenance, version flags) can be stored cleanly.
 */
const serverInfoSchema = new mongoose.Schema(
  {
    serverId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    region: {
      type: String,
      default: 'SEA',
      trim: true
    },
    status: {
      type: String,
      enum: ['online', 'maintenance', 'offline'],
      default: 'online'
    },
    host: {
      type: String,
      default: ''
    },
    port: {
      type: Number,
      default: 7777
    },
    version: {
      type: String,
      default: '1.0.0'
    },
    maxPlayers: {
      type: Number,
      default: 100
    },
    currentPlayers: {
      type: Number,
      default: 0
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    }
  },
  {
    collection: 'serverinfo',
    timestamps: true
  }
);

module.exports = mongoose.model('ServerInfo', serverInfoSchema);
