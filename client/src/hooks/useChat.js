import { useCallback, useEffect, useState } from 'react';
import { api } from '../api.js';

function mergeMessages(...lists) {
  const byId = new Map();
  for (const list of lists) for (const msg of list) byId.set(msg.id, msg);
  return [...byId.values()].sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
}

export function useChat(socket, roomId, connected, user) {
  const [messages, setMessages] = useState([]);
  const [typing, setTyping] = useState({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [thread, setThread] = useState(null);
  const [threadMessages, setThreadMessages] = useState([]);

  useEffect(() => {
    if (!socket || !roomId) return;
    setMessages([]); setTyping({}); setLoading(true); setError(''); setThread(null);
    const onNew = (msg) => {
      if (msg.roomId !== roomId) return;
      if (msg.parentMessageId) {
        setThreadMessages((prev) => mergeMessages(prev, [msg]));
        setMessages((prev) => prev.map((item) => item.id === msg.parentMessageId ? { ...item, replyCount: (item.replyCount || 0) + 1 } : item));
      } else setMessages((prev) => mergeMessages(prev, [msg]));
      if (msg.senderId !== user?.id) socket.emit('message:read', { messageId: msg.id });
      setTyping((prev) => { const next = { ...prev }; delete next[msg.senderId]; return next; });
    };
    const onTyping = (evt) => {
      if (evt.roomId !== roomId) return;
      setTyping((prev) => { const next = { ...prev }; if (evt.isTyping) next[evt.userId] = evt.username; else delete next[evt.userId]; return next; });
    };
    const onChanged = (msg) => {
      if (msg.roomId !== roomId) return;
      setMessages((prev) => mergeMessages(prev.map((item) => item.id === msg.id ? msg : item), [msg]));
      setThreadMessages((prev) => mergeMessages(prev.map((item) => item.id === msg.id ? msg : item), [msg]));
    };
    const onCleared = (event) => {
      if (event.roomId !== roomId) return;
      const removed = new Set(event.removedIds);
      setMessages((prev) => prev.filter((msg) => !removed.has(msg.id)));
      setThreadMessages((prev) => prev.filter((msg) => !removed.has(msg.id)));
    };
    socket.on('message:new', onNew); socket.on('typing', onTyping);
    socket.on('message:edit', onChanged); socket.on('message:delete', onChanged);
    socket.on('message:reaction', onChanged); socket.on('message:read', onChanged);
    socket.on('room:messages-cleared', onCleared);
    return () => {
      socket.off('message:new', onNew); socket.off('typing', onTyping);
      socket.off('message:edit', onChanged); socket.off('message:delete', onChanged);
      socket.off('message:reaction', onChanged); socket.off('message:read', onChanged);
      socket.off('room:messages-cleared', onCleared);
      if (socket.connected) socket.emit('room:leave', { roomId });
    };
  }, [socket, roomId, user?.id]);

  useEffect(() => {
    if (!socket || !roomId) return;
    let cancelled = false;
    if (connected) {
      socket.emit('room:join', { roomId }, (res) => { if (!cancelled && !res?.ok) setError(res?.error || 'Could not join this room.'); });
      socket.emit('room:read', { roomId });
    }
    api.getMessages(roomId, null, user?.id)
      .then((history) => { if (!cancelled) { setMessages((prev) => mergeMessages(history, prev)); history.filter((m) => m.senderId !== user?.id).forEach((m) => socket.emit('message:read', { messageId: m.id })); } })
      .catch((err) => !cancelled && setError(err.message))
      .finally(() => !cancelled && setLoading(false));
    return () => { cancelled = true; };
  }, [socket, roomId, connected, user?.id]);

  const send = useCallback((text, attachment, parentMessageId) => new Promise((resolve) => {
    if (!socket?.connected) return resolve({ ok: false, error: 'You are offline. Reconnecting...' });
    socket.emit('message:send', { roomId, text, attachment, parentMessageId }, resolve);
  }), [socket, roomId]);
  const action = useCallback((name, payload) => new Promise((resolve) => {
    if (!socket?.connected) return resolve({ ok: false, error: 'You are offline.' });
    socket.emit(`message:${name}`, payload, resolve);
  }), [socket]);
  const openThread = useCallback(async (message) => {
    setThread(message);
    try { setThreadMessages(await api.getMessages(roomId, null, user?.id, message.id)); }
    catch (err) { setError(err.message); }
  }, [roomId, user?.id]);
  const loadAroundMessage = useCallback(async (message) => {
    try {
      const before = new Date(new Date(message.createdAt).getTime() + 1).toISOString();
      const history = await api.getMessages(roomId, before, user?.id);
      setMessages((prev) => mergeMessages(prev, history));
      setTimeout(() => document.getElementById(`message-${message.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 0);
    } catch (err) { setError(err.message); }
  }, [roomId, user?.id]);
  const setTypingState = useCallback((isTyping) => {
    if (socket?.connected && roomId) socket.emit('typing', { roomId, isTyping });
  }, [socket, roomId]);

  return { messages, typing, loading, error, send, setTypingState, action, thread, threadMessages, openThread, loadAroundMessage, closeThread: () => setThread(null) };
}
