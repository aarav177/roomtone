import mongoose from 'mongoose';
import User from '../models/User.js';
import { httpError } from '../utils/httpError.js';
import crypto from 'crypto';
import { createSessionToken } from '../utils/session.js';
import Room from '../models/Room.js';
import Message from '../models/Message.js';

const USERNAME_RE = /^[a-zA-Z0-9_]{2,20}$/;

export function serializeUser(doc) {
  return {
    id: doc._id.toString(),
    username: doc.username,
    isOnline: doc.isOnline,
    lastSeen: doc.lastSeen,
    status: doc.isOnline ? (doc.status || 'online') : 'offline',
    statusNote: doc.statusNote || '',
    currentRoom: doc.currentRoom || '',
  };
}

export async function loginOrCreate(username, password) {
  const name = String(username ?? '').trim();
  if (!USERNAME_RE.test(name)) {
    throw httpError(400, 'Use 2-20 letters, numbers or underscores.');
  }
  const pass = String(password || '');
  if (pass.length < 8 || pass.length > 128) throw httpError(400, 'Password must be 8-128 characters.');
  let doc = await User.findOne({ username: name.toLowerCase() }).select('+passwordHash');
  const salt = crypto.randomBytes(16).toString('hex');
  const passwordHash = `${salt}:${crypto.scryptSync(pass, salt, 64).toString('hex')}`;
  if (!doc) doc = await User.create({ username: name.toLowerCase(), passwordHash });
  else if (!doc.passwordHash) {
    // Existing demo accounts need a password the first time after this upgrade.
    doc.passwordHash = passwordHash;
    await doc.save();
  } else {
    const [storedSalt, storedHash] = doc.passwordHash.split(':');
    const candidate = crypto.scryptSync(pass, storedSalt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (candidate.length !== expected.length || !crypto.timingSafeEqual(candidate, expected)) throw httpError(401, 'Incorrect username or password.');
  }
  return { user: serializeUser(doc), token: createSessionToken(doc._id.toString()) };
}

export async function findUserById(id) {
  if (!mongoose.isValidObjectId(id)) return null;
  const doc = await User.findById(id);
  return doc ? serializeUser(doc) : null;
}

export async function listUsers() {
  const docs = await User.find().sort({ username: 1 });
  return docs.map(serializeUser);
}

export async function setPresence(userId, isOnline) {
  const update = { isOnline, lastSeen: new Date() };
  if (!isOnline) update.currentRoom = '';
  const doc = await User.findByIdAndUpdate(
    userId,
    update,
    { new: true }
  );
  return serializeUser(doc);
}

export async function resetAllPresence() {
  await User.updateMany({ isOnline: true }, { isOnline: false, lastSeen: new Date() });
}

export async function updateUserPresence(userId, { status, statusNote, currentRoom }) {
  const update = {};
  if (['online', 'away', 'busy'].includes(status)) update.status = status;
  if (statusNote !== undefined) update.statusNote = String(statusNote).slice(0, 80);
  if (currentRoom !== undefined) update.currentRoom = String(currentRoom).slice(0, 30);
  const doc = await User.findByIdAndUpdate(userId, update, { new: true });
  if (!doc) throw httpError(404, 'User not found.');
  return serializeUser(doc);
}

export async function getRoomNotificationMode(userId, roomId) {
  const user = await User.findById(userId).select('roomNotificationSettings');
  return user?.roomNotificationSettings.find((setting) => setting.roomId === roomId)?.mode || 'all';
}

export async function setRoomNotificationMode(userId, roomId, mode) {
  if (!['all', 'mentions', 'muted'].includes(mode)) throw httpError(400, 'Choose all, mentions, or muted notifications.');
  const user = await User.findById(userId);
  if (!user) throw httpError(404, 'User not found.');
  const setting = user.roomNotificationSettings.find((entry) => entry.roomId === roomId);
  if (setting) setting.mode = mode;
  else user.roomNotificationSettings.push({ roomId, mode });
  await user.save();
  return mode;
}

export async function getUnreadRoomCounts(userId) {
  const rooms = await Room.find({ $or: [
    { kind: { $ne: 'direct' }, isPrivate: { $ne: true } },
    { kind: 'direct', members: userId },
    { kind: { $ne: 'direct' }, createdBy: userId },
    { kind: { $ne: 'direct' }, allowedUsers: userId },
  ] }).distinct('_id');
  const counts = await Message.aggregate([
    { $match: { room: { $in: rooms }, sender: { $ne: new mongoose.Types.ObjectId(userId) }, 'readBy.userId': { $ne: new mongoose.Types.ObjectId(userId) } } },
    { $group: { _id: '$room', count: { $sum: 1 }, mentions: { $sum: { $cond: [{ $in: [new mongoose.Types.ObjectId(userId), { $ifNull: ['$mentions', []] }] }, 1, 0] } } } },
  ]);
  return Object.fromEntries(counts.map((entry) => [entry._id.toString(), { count: entry.count, mentions: entry.mentions }]));
}
