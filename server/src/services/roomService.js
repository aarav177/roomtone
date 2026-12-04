import mongoose from 'mongoose';
import Room from '../models/Room.js';
import User from '../models/User.js';
import { httpError } from '../utils/httpError.js';

export function serializeRoom(doc) {
  return { id: doc._id.toString(), name: doc.label || doc.name, kind: doc.kind || 'public', topic: doc.topic || '', creatorId: doc.createdBy?.toString() || null, isPrivate: Boolean(doc.isPrivate), allowedUsers: (doc.allowedUsers || []).map((id) => id.toString()), pinnedMessages: (doc.pinnedMessages || []).map((item) => item?._id ? { id: item._id.toString(), text: item.text, senderName: item.senderName, createdAt: item.createdAt } : String(item)) };
}

export async function ensureDefaultRooms() {
  for (const name of ['general', 'random', 'help']) {
    await Room.updateOne({ name }, { $setOnInsert: { name } }, { upsert: true });
  }
}

export async function listRooms(userId) {
  const docs = await Room.find({ $or: [
    { kind: { $ne: 'direct' }, isPrivate: { $ne: true } },
    ...(userId ? [{ kind: 'direct', members: userId }, { kind: { $ne: 'direct' }, createdBy: userId }, { kind: { $ne: 'direct' }, allowedUsers: userId }] : []),
  ] }).populate('members', 'username').populate('pinnedMessages', 'text senderName createdAt').sort({ createdAt: 1 });
  return docs.map((doc) => {
    const room = serializeRoom(doc);
    if (doc.kind === 'direct' && userId) {
      const peer = doc.members.find((member) => member._id.toString() !== userId);
      room.name = `@${peer?.username || 'user'}`;
    }
    return room;
  });
}

export async function getDirectRoom(userId, otherUserId) {
  if (!mongoose.isValidObjectId(otherUserId) || userId === otherUserId) throw httpError(400, 'Choose another valid user.');
  const pair = [userId, otherUserId].sort();
  const other = await User.findById(otherUserId);
  if (!other) throw httpError(404, 'User not found.');
  const directKey = pair.join(':');
  const doc = await Room.findOneAndUpdate(
    { directKey },
    { $setOnInsert: { name: `dm-${pair.map((id) => id.slice(-12)).join('-')}`, label: `@${other.username}`, kind: 'direct', members: pair, directKey } },
    { upsert: true, new: true }
  );
  return { ...serializeRoom(doc), name: `@${other.username}` };
}

export async function updateRoom(roomId, changes, userId) {
  const { topic, pinMessageId, isPrivate, allowedUserId, removeAllowedUserId } = changes;
  const room = await Room.findById(roomId);
  if (!room) throw httpError(404, 'Room not found.');
  if (room.kind === 'direct') throw httpError(400, 'Room settings are only available for public rooms.');
  const managesPrivacy = isPrivate !== undefined || allowedUserId !== undefined || removeAllowedUserId !== undefined;
  if (managesPrivacy && (!userId || room.createdBy?.toString() !== userId)) throw httpError(403, 'Only the room creator can change privacy or members.');
  if (topic !== undefined) room.topic = String(topic).trim().slice(0, 160);
  if (isPrivate !== undefined) {
    room.isPrivate = Boolean(isPrivate);
    if (room.isPrivate) await User.updateMany({ currentRoom: room.name }, { currentRoom: '' });
  }
  if (allowedUserId !== undefined) {
    if (!mongoose.isValidObjectId(allowedUserId) || !(await User.exists({ _id: allowedUserId }))) throw httpError(404, 'User not found.');
    if (allowedUserId === userId) throw httpError(400, 'You already have access as the creator.');
    if (!room.allowedUsers.some((id) => id.toString() === allowedUserId)) room.allowedUsers.push(allowedUserId);
  }
  if (removeAllowedUserId !== undefined) room.allowedUsers = room.allowedUsers.filter((id) => id.toString() !== removeAllowedUserId);
  if (pinMessageId !== undefined) {
    const Message = (await import('../models/Message.js')).default;
    if (!(await Message.exists({ _id: pinMessageId, room: roomId, parentMessage: null }))) throw httpError(404, 'Message not found.');
    const idx = room.pinnedMessages.findIndex((id) => (id._id || id).toString() === pinMessageId);
    if (idx >= 0) room.pinnedMessages.splice(idx, 1); else room.pinnedMessages.push(pinMessageId);
    if (room.pinnedMessages.length > 20) room.pinnedMessages.shift();
  }
  await room.save();
  await room.populate('pinnedMessages', 'text senderName createdAt');
  return serializeRoom(room);
}

export async function createRoom(name, creatorId, isPrivate = false) {
  const clean = String(name ?? '').trim().toLowerCase().replace(/\s+/g, '-');
  if (!/^[a-z0-9-]{2,30}$/.test(clean)) {
    throw httpError(400, 'Room names use 2-30 letters, numbers or dashes.');
  }
  if (await Room.exists({ name: clean })) throw httpError(409, 'That room already exists.');
  if (!mongoose.isValidObjectId(creatorId) || !(await User.exists({ _id: creatorId }))) throw httpError(401, 'Sign in again to create a room.');
  return serializeRoom(await Room.create({ name: clean, createdBy: creatorId, isPrivate: Boolean(isPrivate) }));
}

export async function getRoomOrThrow(roomId) {
  if (!mongoose.isValidObjectId(roomId)) throw httpError(400, 'Invalid room.');
  const doc = await Room.findById(roomId);
  if (!doc) throw httpError(404, 'Room not found.');
  return serializeRoom(doc);
}

export async function getRoomForUserOrThrow(roomId, userId) {
  if (!mongoose.isValidObjectId(roomId)) throw httpError(400, 'Invalid room.');
  const doc = await Room.findById(roomId);
  if (!doc) throw httpError(404, 'Room not found.');
  if (doc.kind === 'direct' && !doc.members.some((member) => member.toString() === userId)) throw httpError(403, 'You are not a member of this conversation.');
  if (doc.kind !== 'direct' && doc.isPrivate && doc.createdBy?.toString() !== userId && !doc.allowedUsers.some((member) => member.toString() === userId)) throw httpError(403, 'This room is private. Ask its creator for access.');
  return serializeRoom(doc);
}

async function getOwnedRoom(roomId, userId) {
  const room = await Room.findById(roomId);
  if (!room) throw httpError(404, 'Room not found.');
  if (room.kind === 'direct' || !userId || room.createdBy?.toString() !== userId) throw httpError(403, 'Only the room creator can manage it.');
  return room;
}

export async function clearRoomMessages(roomId, userId, count = 0) {
  const room = await getOwnedRoom(roomId, userId);
  const Message = (await import('../models/Message.js')).default;
  const query = { room: roomId };
  let removedIds;
  if (count > 0) {
    const latest = await Message.find(query).sort({ createdAt: -1 }).limit(count).select('_id');
    const ids = new Map(latest.map((message) => [message._id.toString(), message._id]));
    let frontier = [...ids.values()];
    while (frontier.length) {
      const children = await Message.find({ room: roomId, parentMessage: { $in: frontier } }).select('_id');
      frontier = children.map((message) => message._id).filter((id) => {
        const key = id.toString();
        if (ids.has(key)) return false;
        ids.set(key, id);
        return true;
      });
    }
    const remove = [...ids.values()];
    removedIds = remove.map((id) => id.toString());
    await Message.deleteMany({ _id: { $in: remove } });
  } else {
    const all = await Message.find(query).select('_id');
    removedIds = all.map((message) => message._id.toString());
    await Message.deleteMany(query);
  }
  room.pinnedMessages = room.pinnedMessages.filter((id) => !removedIds.includes(id.toString()));
  await room.save();
  return { room: serializeRoom(room), removedIds };
}

export async function deleteRoom(roomId, userId) {
  const room = await getOwnedRoom(roomId, userId);
  const Message = (await import('../models/Message.js')).default;
  await Message.deleteMany({ room: roomId });
  await User.updateMany({ currentRoom: room.name }, { currentRoom: '' });
  await Room.deleteOne({ _id: roomId });
  return serializeRoom(room);
}
