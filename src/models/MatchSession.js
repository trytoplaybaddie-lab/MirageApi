const mongoose = require('mongoose');

const matchPlayerSchema = new mongoose.Schema(
  {
    playerId: { type: String, required: true },
    username: { type: String, default: '' },
    role: { type: String, enum: ['survivor', 'hunter'], required: true },
    ticketId: { type: String, required: true }
  },
  { _id: false }
);

const matchSessionSchema = new mongoose.Schema(
  {
    matchId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    mode: {
      type: String,
      enum: ['quickplay', 'ranked', 'custom'],
      default: 'quickplay'
    },
    region: {
      type: String,
      default: 'SEA',
      trim: true
    },
    status: {
      type: String,
      enum: ['ready', 'in_progress', 'ended', 'cancelled'],
      default: 'ready'
    },
    server: {
      serverId: { type: String, default: null },
      host: { type: String, default: '' },
      port: { type: Number, default: 7777 }
    },
    players: {
      type: [matchPlayerSchema],
      default: []
    },
    mapId: {
      type: String,
      default: 'default'
    }
  },
  {
    collection: 'matchmaking_matches',
    timestamps: true
  }
);

module.exports = mongoose.model('MatchSession', matchSessionSchema);
