import { Router } from 'express';
import { asyncHandler } from '../utils/asyncHandler.js';
import { listUsers, updateUserPresence } from '../services/userService.js';
import { getDirectRoom, getRoomForUserOrThrow } from '../services/roomService.js';
import { getRoomNotificationMode, setRoomNotificationMode, getUnreadRoomCounts } from '../services/userService.js';

const router = Router();

router.get('/me/unread', asyncHandler(async (req, res) => {
  res.json({ unread: await getUnreadRoomCounts(req.user.id) });
}));

router.get('/me/notifications/:roomId', asyncHandler(async (req, res) => {
  await getRoomForUserOrThrow(req.params.roomId, req.user.id);
  res.json({ mode: await getRoomNotificationMode(req.user.id, req.params.roomId) });
}));

router.patch('/me/notifications/:roomId', asyncHandler(async (req, res) => {
  await getRoomForUserOrThrow(req.params.roomId, req.user.id);
  res.json({ mode: await setRoomNotificationMode(req.user.id, req.params.roomId, req.body?.mode) });
}));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    res.json({ users: await listUsers() });
  })
);

router.post('/:userId/dm/:otherUserId', asyncHandler(async (req, res) => {
  if (req.params.userId !== req.user.id) return res.status(403).json({ error: 'Not allowed.' });
  res.json({ room: await getDirectRoom(req.user.id, req.params.otherUserId) });
}));

router.patch('/:userId/presence', asyncHandler(async (req, res) => {
  if (req.params.userId !== req.user.id) return res.status(403).json({ error: 'Not allowed.' });
  const user = await updateUserPresence(req.user.id, req.body || {});
  req.app.get('io')?.emit('presence:update', user);
  res.json({ user });
}));

export default router;
