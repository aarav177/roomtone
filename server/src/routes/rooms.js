import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createRoom, getRoomForUserOrThrow, listRooms, updateRoom, clearRoomMessages, deleteRoom } from '../services/roomService.js';
import { getHistory, searchMessages } from '../services/messageService.js';
import User from '../models/User.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ rooms: await listRooms(req.user.id) });
  })
);

router.post(
  '/',
  asyncHandler(async (req, res) => {
    const room = await createRoom(req.body?.name, req.user.id, req.body?.isPrivate);
    const io = req.app.get('io');
    if (room.isPrivate && io) {
      for (const socket of await io.fetchSockets()) if (socket.data.user?.id === req.user.id) socket.emit('room:created', room);
    } else io?.emit('room:created', room);
    res.status(201).json({ room });
  })
);

router.get(
  '/:roomId/messages',
  asyncHandler(async (req, res) => {
    await getRoomForUserOrThrow(req.params.roomId, req.user.id);
    const messages = await getHistory(req.params.roomId, {
      before: req.query.before,
      limit: req.query.limit,
      parentMessageId: req.query.parent || null,
    });
    res.json({ messages });
  })
);

router.get('/search', asyncHandler(async (req, res) => {
  if (req.query.roomId) await getRoomForUserOrThrow(req.query.roomId, req.user.id);
  res.json({ messages: await searchMessages({ query: req.query.q, author: req.query.author, date: req.query.date, roomId: req.query.roomId, userId: req.user.id }) });
}));

router.patch('/:roomId', asyncHandler(async (req, res) => {
  const io = req.app.get('io');
  const room = await updateRoom(req.params.roomId, req.body || {}, req.user.id);
  if (room.isPrivate && io) {
    const sockets = await io.fetchSockets();
    for (const socket of sockets) {
      const id = socket.data.user?.id;
      if (id === room.creatorId || room.allowedUsers.includes(id)) socket.emit('room:updated', room);
      else {
        socket.leave(room.id);
        socket.emit('room:access-revoked', { roomId: room.id });
      }
    }
  } else {
    io?.emit('room:updated', room);
  }
  res.json({ room });
}));

router.post('/:roomId/clear', asyncHandler(async (req, res) => {
  const count = Number(req.body?.count || 0);
  if (![0, 5, 15, 25].includes(count)) return res.status(400).json({ error: 'Choose 5, 15, 25, or 0 to clear all messages.' });
  const result = await clearRoomMessages(req.params.roomId, req.user.id, count);
  const io = req.app.get('io');
  if (io) {
    const recipients = result.room.isPrivate
      ? [result.room.creatorId, ...result.room.allowedUsers]
      : (await User.distinct('_id')).map((id) => id.toString());
    for (const id of recipients.filter(Boolean)) io.to(`user:${id}`).emit('room:messages-cleared', { roomId: req.params.roomId, removedIds: result.removedIds });
  }
  if (result.room.isPrivate && io) {
    for (const socket of await io.fetchSockets()) {
      const id = socket.data.user?.id;
      if (id === result.room.creatorId || result.room.allowedUsers.includes(id)) socket.emit('room:updated', result.room);
    }
  } else io?.emit('room:updated', result.room);
  res.json({ room: result.room, removedCount: result.removedIds.length });
}));

router.delete('/:roomId', asyncHandler(async (req, res) => {
  const io = req.app.get('io');
  const room = await deleteRoom(req.params.roomId, req.user.id);
  const sockets = await io?.in(room.id).fetchSockets();
  for (const socket of sockets || []) socket.leave(room.id);
  io?.emit('room:deleted', { roomId: room.id });
  res.json({ room });
}));

export default router;
