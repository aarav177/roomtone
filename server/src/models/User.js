import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, select: false },
    isOnline: { type: Boolean, default: false },
    lastSeen: { type: Date, default: null },
    status: { type: String, enum: ['online', 'away', 'busy'], default: 'online' },
    statusNote: { type: String, maxlength: 80, default: '' },
    currentRoom: { type: String, default: '' },
    roomNotificationSettings: [{ roomId: String, mode: { type: String, enum: ['all', 'mentions', 'muted'], default: 'all' } }],
  },
  { timestamps: true }
);

export default mongoose.model('User', userSchema);
