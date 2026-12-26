const mongoose = require('mongoose');

/**
 * Schema for storing serverinfo in MongoDB.
 * Uses strict: false so existing HSHO-PrivateServer.serverinfo documents
 * (correctversion, serverVersion, ServerDevVersion, IsOnline, IsDevOnline)
 * work seamlessly alongside optional metadata fields.
 */
const serverInfoSchema = new mongoose.Schema(
  {
    correctversion: {
      type: Boolean,
      default: true
    },
    serverVersion: {
      type: String,
      default: '1.0.6.0'
    },
    ServerDevVersion: {
      type: String,
      default: '0.0.0.1'
    },
    IsOnline: {
      type: Boolean,
      default: true
    },
    IsDevOnline: {
      type: Boolean,
      default: false
    },
    serverId: {
      type: String,
      trim: true
    },
    name: {
      type: String,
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
      default: '1.0.6.0'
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
    timestamps: true,
    strict: false
  }
);

module.exports = mongoose.model('ServerInfo', serverInfoSchema);
