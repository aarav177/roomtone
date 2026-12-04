import { getRoomForUserOrThrow } from '../services/roomService.js';
import { createMessage, updateMessage, markRoomRead } from '../services/messageService.js';
import { updateUserPresence } from '../services/userService.js';
import Message from '../models/Message.js';
import Room from '../models/Room.js';
import UserModel from '../models/User.js';

// Every handler takes an optional acknowledgement callback so the client knows if it worked.
const ackOf = (ack) => (typeof ack === 'function' ? ack : () => {});

export function registerChatHandlers(io, socket) {
  const { user } = socket.data;

  socket.on('room:join', async (payload, ack) => {
    const reply = ackOf(ack);
    try {
      const room = await getRoomForUserOrThrow(payload?.roomId, user.id);
      socket.join(room.id);
      socket.to(room.id).emit('room:user-joined', { roomId: room.id, user });
      reply({ ok: true });
    } catch (err) {
      reply({ ok: false, error: err.message });
    }
  });

  socket.on('room:leave', (payload, ack) => {
    const roomId = payload?.roomId;
    if (typeof roomId === 'string' && socket.rooms.has(roomId)) {
      socket.leave(roomId);
      socket.to(roomId).emit('room:user-left', { roomId, user });
      socket.to(roomId).emit('typing', { roomId, userId: user.id, username: user.username, isTyping: false });
    }
    ackOf(ack)({ ok: true });
  });

  socket.on('room:read', async (payload) => {
    try {
      await getRoomForUserOrThrow(payload?.roomId, user.id);
      await markRoomRead(payload.roomId, user);
    } catch (err) { console.error('mark room read failed:', err); }
  });

  socket.on('message:send', async (payload, ack) => {
    const reply = ackOf(ack);
    try {
      const roomId = payload?.roomId;
      if (typeof roomId !== 'string' || !socket.rooms.has(roomId)) {
        throw new Error('Join the room before sending messages.');
      }
      await getRoomForUserOrThrow(roomId, user.id);
      // Save first, then broadcast, so everyone sees exactly what was stored.
      const message = await createMessage({ roomId, user, text: payload?.text, parentMessageId: payload?.parentMessageId, attachment: payload?.attachment });
      io.to(roomId).emit('message:new', message);
      try { await publishActivity(io, roomId, user.id, message); }
      catch (err) { console.error('message activity dispatch failed:', err); }
      reply({ ok: true, message });
    } catch (err) {
      reply({ ok: false, error: err.message });
    }
  });

  for (const action of ['edit', 'delete', 'react', 'read']) {
    socket.on(`message:${action}`, async (payload, ack) => {
      const reply = ackOf(ack);
      try {
        const target = await Message.findById(payload?.messageId).select('room');
        if (!target || !socket.rooms.has(target.room.toString())) throw new Error('Join the conversation first.');
        const result = await updateMessage(payload?.messageId, user, action, payload);
        io.to(result.roomId).emit(`message:${action === 'react' ? 'reaction' : action === 'read' ? 'read' : action}`, result.message);
        reply({ ok: true, message: result.message });
      } catch (err) { reply({ ok: false, error: err.message }); }
    });
  }

  socket.on('presence:set', async (payload, ack) => {
    const reply = ackOf(ack);
    try {
      const updated = await updateUserPresence(user.id, payload || {});
      io.emit('presence:update', updated);
      reply({ ok: true });
    } catch (err) { reply({ ok: false, error: err.message }); }
  });

  socket.on('typing', (payload) => {
    const roomId = payload?.roomId;
    if (typeof roomId !== 'string' || !socket.rooms.has(roomId)) return;
    socket.to(roomId).emit('typing', {
      roomId,
      userId: user.id,
      username: user.username,
      isTyping: Boolean(payload.isTyping),
    });
  });

  // Fires while the socket is still in its rooms, so we can tell them it's leaving.
  socket.on('disconnecting', () => {
    for (const roomId of socket.rooms) {
      if (roomId === socket.id) continue; // every socket is in a private room named after its id
      socket.to(roomId).emit('room:user-left', { roomId, user });
      socket.to(roomId).emit('typing', { roomId, userId: user.id, username: user.username, isTyping: false });
    }
  });
}

async function publishActivity(io, roomId, senderId, message) {
  const room = await Room.findById(roomId).select('kind members createdBy allowedUsers isPrivate label name');
  if (!room) return;
  let ids;
  if (room.kind === 'direct') ids = room.members.map((id) => id.toString());
  else if (room.isPrivate) ids = [room.createdBy?.toString(), ...room.allowedUsers.map((id) => id.toString())].filter(Boolean);
  else ids = (await UserModel.distinct('_id')).map((id) => id.toString());
  const people = await UserModel.find({ _id: { $in: ids.filter((id) => id !== senderId) } }).select('username roomNotificationSettings');
  const mentions = new Set(message.mentions || []);
  for (const person of people) {
    const mention = mentions.has(person._id.toString());
    const mode = person.roomNotificationSettings.find((setting) => setting.roomId === roomId)?.mode || 'all';
    const notify = mode === 'all' || (mode === 'mentions' && mention);
    io.to(`user:${person._id}`).emit('message:activity', {
      roomId,
      roomName: room.kind === 'direct' ? 'Direct message' : room.label || room.name,
      message: { id: message.id, senderId: message.senderId, senderName: message.senderName, text: message.text, createdAt: message.createdAt, mentions: message.mentions },
      mention,
      notify,
    });
  }
}
