import mongoose from 'mongoose';

const messageSchema = new mongoose.Schema(
  {
    room: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', required: true },
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Denormalised so history loads without a join.
    senderName: { type: String, required: true },
    text: { type: String, default: '', maxlength: 1000 },
    parentMessage: { type: mongoose.Schema.Types.ObjectId, ref: 'Message', default: null },
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null },
    reactions: [{ userId: mongoose.Schema.Types.ObjectId, username: String, emoji: String }],
    readBy: [{ userId: mongoose.Schema.Types.ObjectId, username: String, readAt: Date }],
    mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    attachment: { name: String, type: String, data: String },
  },
  { timestamps: true } // createdAt is the message timestamp
);

// Serves "latest N messages in a room" and cursor pagination on createdAt.
messageSchema.index({ room: 1, createdAt: -1 });
messageSchema.index({ room: 1, parentMessage: 1, createdAt: -1 });
messageSchema.index({ text: 'text' });

export default mongoose.model('Message', messageSchema);
