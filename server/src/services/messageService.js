import Message from '../models/Message.js';
import { httpError } from '../utils/httpError.js';
import User from '../models/User.js';

const MAX_LENGTH = 1000;

export function serializeMessage(doc) {
  return {
    id: doc._id.toString(),
    roomId: doc.room.toString(),
    senderId: doc.sender.toString(),
    senderName: doc.senderName,
    text: doc.text,
    createdAt: doc.createdAt,
    parentMessageId: doc.parentMessage?.toString() ?? null,
    editedAt: doc.editedAt,
    deletedAt: doc.deletedAt,
    reactions: doc.reactions ?? [],
    readBy: doc.readBy ?? [],
    mentions: (doc.mentions || []).map((id) => id.toString()),
    attachment: doc.attachment ?? null,
  };
}

export async function createMessage({ roomId, user, text, parentMessageId, attachment }) {
  const clean = String(text ?? '').trim();
  if (!clean && !attachment) throw httpError(400, 'Add a message or image.');
  if (clean.length > MAX_LENGTH) throw httpError(400, `Messages can be up to ${MAX_LENGTH} characters.`);

  const allowedTypes = ['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'text/csv', 'application/zip', 'application/x-zip-compressed', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'];
  const maxEncoded = attachment?.type?.startsWith('audio/') ? 7000000 : 2800000;
  if (attachment && (!allowedTypes.includes(attachment.type) || typeof attachment.data !== 'string' || !attachment.data.startsWith(`data:${attachment.type};base64,`) || attachment.data.length > maxEncoded)) {
    throw httpError(400, 'Images and files must be under 2 MB; voice clips must be under 5 MB.');
  }
  if (parentMessageId && !(await Message.exists({ _id: parentMessageId, room: roomId }))) {
    throw httpError(404, 'Reply target not found in this room.');
  }
  const mentionedNames = [...new Set((clean.match(/@[a-zA-Z0-9_]{2,20}/g) || []).map((tag) => tag.slice(1).toLowerCase()))];
  const mentionedUsers = mentionedNames.length ? await User.distinct('_id', { username: { $in: mentionedNames } }) : [];
  const doc = await Message.create({
    room: roomId,
    sender: user.id,
    senderName: user.username,
    text: clean,
    parentMessage: parentMessageId || null,
    attachment: attachment ? { name: String(attachment.name || 'image').slice(0, 120), type: attachment.type, data: attachment.data } : undefined,
    mentions: mentionedUsers,
  });
  return serializeMessage(doc);
}

// Cursor pagination: pass `before` (an ISO date) to load older messages.
export async function getHistory(roomId, { before, limit, parentMessageId = null } = {}) {
  const query = { room: roomId, parentMessage: parentMessageId || null };
  if (before) {
    const date = new Date(before);
    if (Number.isNaN(date.getTime())) throw httpError(400, 'Invalid "before" date.');
    query.createdAt = { $lt: date };
  }
  const size = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const docs = await Message.find(query).sort({ createdAt: -1 }).limit(size);
  const ordered = docs.reverse();
  const serialized = ordered.map(serializeMessage);
  if (!parentMessageId && ordered.length) {
    const counts = await Message.aggregate([
      { $match: { parentMessage: { $in: ordered.map((doc) => doc._id) } } },
      { $group: { _id: '$parentMessage', count: { $sum: 1 } } },
    ]);
    const byParent = new Map(counts.map((entry) => [entry._id.toString(), entry.count]));
    serialized.forEach((message) => { message.replyCount = byParent.get(message.id) || 0; });
  }
  return serialized;
}

export async function updateMessage(messageId, user, action, payload = {}) {
  const message = await Message.findById(messageId);
  if (!message) throw httpError(404, 'Message not found.');
  if (['edit', 'delete'].includes(action) && message.sender.toString() !== user.id) throw httpError(403, 'You can only change your own messages.');
  if (action === 'edit') {
    const text = String(payload.text ?? '').trim();
    if (!text || text.length > MAX_LENGTH) throw httpError(400, 'Edited messages must be 1-1000 characters.');
    message.text = text;
    message.editedAt = new Date();
  } else if (action === 'delete') {
    message.text = '';
    message.attachment = undefined;
    message.deletedAt = new Date();
    message.reactions = [];
  } else if (action === 'react') {
    const emoji = String(payload.emoji || '');
    if (!['👍', '❤️', '😂', '🎉', '😮', '😢'].includes(emoji)) throw httpError(400, 'Unsupported reaction.');
    const existing = message.reactions.findIndex((r) => r.userId.toString() === user.id && r.emoji === emoji);
    if (existing >= 0) message.reactions.splice(existing, 1);
    else message.reactions.push({ userId: user.id, username: user.username, emoji });
  } else if (action === 'read') {
    if (!message.readBy.some((r) => r.userId.toString() === user.id)) {
      message.readBy.push({ userId: user.id, username: user.username, readAt: new Date() });
    }
  }
  await message.save();
  return { roomId: message.room.toString(), message: serializeMessage(message) };
}

export async function markRoomRead(roomId, user) {
  await Message.updateMany(
    { room: roomId, sender: { $ne: user.id }, 'readBy.userId': { $ne: user.id } },
    { $push: { readBy: { userId: user.id, username: user.username, readAt: new Date() } } }
  );
}

export async function searchMessages({ query, roomId, userId, author, date, limit = 50 } = {}) {
  const term = String(query || '').trim();
  if (term.length > 0 && term.length < 2 && !author && !date) throw httpError(400, 'Search text needs at least 2 characters, or choose a sender or date.');
  const filter = { deletedAt: null };
  if (term) filter.text = { $regex: term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (author) filter.senderName = { $regex: String(author).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (date) {
    const start = new Date(`${date}T00:00:00.000Z`);
    if (Number.isNaN(start.getTime())) throw httpError(400, 'Invalid search date.');
    const end = new Date(start); end.setUTCDate(end.getUTCDate() + 1);
    filter.createdAt = { $gte: start, $lt: end };
  }
  if (roomId) filter.room = roomId;
  else if (userId) {
    const Room = (await import('../models/Room.js')).default;
    filter.room = { $in: (await Room.find({ $or: [
      { kind: { $ne: 'direct' }, isPrivate: { $ne: true } },
      { kind: 'direct', members: userId },
      { kind: { $ne: 'direct' }, createdBy: userId },
      { kind: { $ne: 'direct' }, allowedUsers: userId },
    ] }).distinct('_id')) };
  }
  const docs = await Message.find(filter).sort({ createdAt: -1 }).limit(Math.min(Number(limit) || 50, 100));
  return docs.map(serializeMessage);
}
