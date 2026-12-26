const mongoose = require('mongoose');

const matchTicketSchema = new mongoose.Schema(
  {
    ticketId: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    playerId: {
      type: String,
      required: true,
      trim: true
    },
    username: {
      type: String,
      default: '',
      trim: true
    },
    role: {
      type: String,
      enum: ['survivor', 'hunter', 'team_a', 'team_b'],
      required: true
    },
    mode: {
      type: String,
      enum: ['quickplay', 'ranked', '4v4', 'custom'],
      default: 'quickplay'
    },
    region: {
      type: String,
      default: 'Asia',
      trim: true
    },
    status: {
      type: String,
      enum: ['queued', 'matched', 'cancelled'],
      default: 'queued'
    },
    matchId: {
      type: String,
      default: null
    }
  },
  {
    collection: 'matchmaking_tickets',
    timestamps: true
  }
);

matchTicketSchema.index({ status: 1, mode: 1, region: 1, role: 1, createdAt: 1 });

module.exports = mongoose.model('MatchTicket', matchTicketSchema);
