import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { createSocket } from '../socket.js';
import { usePresence } from '../hooks/usePresence.js';
import { useChat } from '../hooks/useChat.js';
import RoomList from './RoomList.jsx';
import ChatWindow from './ChatWindow.jsx';
import UserList from './UserList.jsx';

export default function Chat({ user, onLogout }) {
  const [socket, setSocket] = useState(null);
  const [connected, setConnected] = useState(false);
  const [rooms, setRooms] = useState([]);
  const [activeRoomId, setActiveRoomId] = useState(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [topicDraft, setTopicDraft] = useState('');
  const [searchText, setSearchText] = useState('');
  const [searchAuthor, setSearchAuthor] = useState('');
  const [searchDate, setSearchDate] = useState('');
  const [searchRoomId, setSearchRoomId] = useState('');
  const [searchResults, setSearchResults] = useState(null);
  const [jumpMessage, setJumpMessage] = useState(null);
  const [searchError, setSearchError] = useState('');
  const [presenceStatus, setPresenceStatus] = useState(user.status || 'online');
  const [presenceNote, setPresenceNote] = useState(user.statusNote || '');
  const [theme, setTheme] = useState(() => localStorage.getItem('roomtone:theme') || 'forest');
  const unreadKey = `roomtone:unread:${user.id}`;
  const [unread, setUnread] = useState(() => { try { return JSON.parse(localStorage.getItem(unreadKey) || '{}'); } catch { return {}; } });
  const activeRoomRef = useRef(activeRoomId);
  const [notificationMode, setNotificationMode] = useState('all');
  const [notificationPermission, setNotificationPermission] = useState(() => globalThis.Notification?.permission || 'default');

  // One socket for the whole session. Closing it is what marks the user offline.
  useEffect(() => {
    const s = createSocket(user.token);
    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));
    s.on('connect_error', (err) => {
      setConnected(false);
      // The stored user no longer exists (for example the database was reset).
      if (err.message === 'Unknown user') onLogout();
    });
    setSocket(s);
    return () => s.disconnect();
  }, [user.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const addRoom = (room) =>
    setRooms((prev) => (prev.some((r) => r.id === room.id) ? prev : [...prev, room]));

  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? null;

  useEffect(() => {
    localStorage.setItem('roomtone:theme', theme);
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  useEffect(() => { activeRoomRef.current = activeRoomId; }, [activeRoomId]);
  useEffect(() => { localStorage.setItem(unreadKey, JSON.stringify(unread)); }, [unread, unreadKey]);
  useEffect(() => {
    api.getUnread().then((counts) => setUnread((prev) => {
      const merged = { ...prev };
      for (const [roomId, value] of Object.entries(counts)) {
        if (roomId === activeRoomRef.current) continue;
        merged[roomId] = { count: Math.max(value.count, prev[roomId]?.count || 0), mentions: Math.max(value.mentions, prev[roomId]?.mentions || 0) };
      }
      return merged;
    })).catch((err) => setLoadError(err.message));
  }, [user.id]);

  useEffect(() => {
    api
      .getRooms(user.id)
      .then((list) => {
        setRooms(list);
        setUnread((prev) => Object.fromEntries(Object.entries(prev).filter(([roomId]) => list.some((room) => room.id === roomId))));
        setActiveRoomId((current) => current ?? list[0]?.id ?? null);
      })
      .catch((err) => setLoadError(err.message));
  }, []);

  useEffect(() => { setTopicDraft(activeRoom?.topic || ''); }, [activeRoom?.id, activeRoom?.topic]);

  useEffect(() => {
    if (!activeRoomId) return;
    setUnread((prev) => { const next = { ...prev }; delete next[activeRoomId]; return next; });
    api.getRoomNotifications(activeRoomId).then(setNotificationMode).catch((err) => setLoadError(err.message));
  }, [activeRoomId]);

  useEffect(() => {
    if (!socket) return;
    const onUpdated = (room) => {
      const canSee = !room.isPrivate || room.creatorId === user.id || room.allowedUsers?.includes(user.id);
      setRooms((prev) => canSee ? (prev.some((item) => item.id === room.id) ? prev.map((item) => item.id === room.id ? room : item) : [...prev, room]) : prev.filter((item) => item.id !== room.id));
    };
    const removeRoom = ({ roomId }) => {
      const fallback = rooms.find((room) => room.id !== roomId)?.id ?? null;
      setRooms((prev) => prev.filter((room) => room.id !== roomId));
      setUnread((prev) => { const next = { ...prev }; delete next[roomId]; return next; });
      setActiveRoomId((current) => current === roomId ? fallback : current);
    };
    const onRevoked = ({ roomId }) => { const hadRoom = rooms.some((room) => room.id === roomId); removeRoom({ roomId }); if (hadRoom) setLoadError('The room creator removed your access to a private room.'); };
    socket.on('room:updated', onUpdated);
    socket.on('room:deleted', removeRoom);
    socket.on('room:access-revoked', onRevoked);
    const onMessagesCleared = ({ roomId }) => {
      api.getUnread().then((counts) => setUnread((prev) => {
        const next = { ...prev };
        if (counts[roomId]?.count) next[roomId] = counts[roomId]; else delete next[roomId];
        return next;
      })).catch(() => {});
    };
    socket.on('room:messages-cleared', onMessagesCleared);
    return () => { socket.off('room:updated', onUpdated); socket.off('room:deleted', removeRoom); socket.off('room:access-revoked', onRevoked); socket.off('room:messages-cleared', onMessagesCleared); };
  }, [socket, user.id, rooms]);

  useEffect(() => {
    if (!socket) return;
    const onActivity = (event) => {
      if (event.message.senderId === user.id) return;
      if (event.roomId !== activeRoomId) setUnread((prev) => ({ ...prev, [event.roomId]: { count: (prev[event.roomId]?.count || 0) + 1, mentions: (prev[event.roomId]?.mentions || 0) + (event.mention ? 1 : 0) } }));
      if (event.notify && event.roomId !== activeRoomId && globalThis.Notification?.permission === 'granted') {
        new Notification(`${event.mention ? 'Mention' : 'New message'} · ${event.roomName}`, { body: `${event.message.senderName}: ${event.message.text || 'Sent an attachment'}` });
      }
    };
    socket.on('message:activity', onActivity);
    return () => socket.off('message:activity', onActivity);
  }, [socket, user.id, activeRoomId]);

  useEffect(() => {
    if (socket?.connected && activeRoom) socket.emit('presence:set', { currentRoom: activeRoom.kind === 'direct' || activeRoom.isPrivate ? '' : activeRoom.name });
  }, [socket, activeRoom?.id, activeRoom?.isPrivate, connected]);

  useEffect(() => {
    if (!socket) return;
    socket.on('room:created', addRoom);
    return () => socket.off('room:created', addRoom);
  }, [socket]);

  const users = usePresence(socket);
  const sortedUsers = useMemo(
    () => [...users].sort((a, b) => a.username.localeCompare(b.username)),
    [users]
  );
  const chat = useChat(socket, activeRoomId, connected, user);
  const onlineCount = users.filter((u) => u.isOnline).length;

  const startDm = async (person) => {
    try {
      const room = await api.startDm(user.id, person.id);
      addRoom(room);
      setActiveRoomId(room.id);
      setPeopleOpen(false);
    } catch (err) { setLoadError(err.message); }
  };

  const saveTopic = async () => {
    try {
      const room = await api.updateRoom(activeRoomId, { topic: topicDraft });
      setRooms((prev) => prev.map((item) => item.id === room.id ? room : item));
    } catch (err) { setLoadError(err.message); }
  };

  const changeNotificationMode = async (mode) => {
    setNotificationMode(mode);
    try { await api.setRoomNotifications(activeRoomId, mode); }
    catch (err) { setLoadError(err.message); }
  };

  const enableNotifications = async () => {
    if (!globalThis.Notification) { setLoadError('Browser notifications are not supported here.'); return; }
    try { setNotificationPermission(await Notification.requestPermission()); }
    catch { setLoadError('The browser could not enable notifications. Check its site permissions.'); }
  };

  const manageRoom = async (action, room, value) => {
    try {
      if (action === 'privacy' || action === 'allow' || action === 'remove') {
        const changes = { userId: user.id };
        if (action === 'privacy') changes.isPrivate = value;
        if (action === 'allow') changes.allowedUserId = value;
        if (action === 'remove') changes.removeAllowedUserId = value;
        const updated = await api.updateRoom(room.id, changes);
        setRooms((prev) => prev.map((item) => item.id === room.id ? updated : item));
      } else if (action === 'clear') {
        const message = value === 0 ? 'Delete every message in this room?' : `Delete the newest ${value} messages and their replies?`;
        if (!window.confirm(message)) return;
        const result = await api.clearRoom(room.id, user.id, value);
        setRooms((prev) => prev.map((item) => item.id === room.id ? result.room : item));
      } else if (action === 'delete') {
        if (!window.confirm(`Delete #${room.name} and all its messages? This cannot be undone.`)) return;
        await api.deleteRoom(room.id, user.id);
      }
    } catch (err) { setLoadError(err.message); }
  };

  const search = async (e) => {
    e.preventDefault(); setSearchError('');
    try { setSearchResults(await api.search(searchText, user.id, searchRoomId, searchAuthor, searchDate)); }
    catch (err) { setSearchError(err.message); }
  };

  return (
    <div className="shell" data-theme={theme}>
        <RoomList
        rooms={rooms}
        activeId={activeRoomId}
        currentUserId={user.id}
        users={users}
        onRoomAction={manageRoom}
        unread={unread}
        onSelect={setActiveRoomId}
        onCreated={(room) => {
          addRoom(room);
          setActiveRoomId(room.id);
        }}
      />

      <main className="chat">
        <header className="chat-head">
          <h2>{activeRoom ? `${activeRoom.kind === 'direct' ? '' : '# '}${activeRoom.name}` : 'Roomtone'}</h2>
          <span className={`status ${connected ? 'live' : 'down'}`} role="status">
            {connected ? 'Connected' : 'Reconnecting...'}
          </span>
          <span className="spacer" />
          <label className="theme-picker">✦ <span className="sr-only">Chat theme</span><select aria-label="Choose chat theme" value={theme} onChange={(e) => setTheme(e.target.value)}><option value="forest">Forest</option><option value="midnight">Midnight</option><option value="lavender">Lavender</option><option value="sunset">Sunset</option></select></label>
          <select aria-label="Room notifications" value={notificationMode} disabled={!activeRoom} onChange={(e) => changeNotificationMode(e.target.value)}><option value="all">Notify: all</option><option value="mentions">Notify: mentions</option><option value="muted">Muted</option></select>
          <button className="ghost notification-enable" onClick={enableNotifications}>{notificationPermission === 'granted' ? 'Alerts on' : 'Enable alerts'}</button>
          <select aria-label="Set your presence" value={presenceStatus} onChange={(e) => { setPresenceStatus(e.target.value); socket?.emit('presence:set', { status: e.target.value }); }}>
            <option value="online">Online</option><option value="away">Away</option><option value="busy">Busy</option>
          </select>
          <input className="presence-note" aria-label="Set a status note" placeholder="Set a note" maxLength={80} value={presenceNote} onChange={(e) => setPresenceNote(e.target.value)} onBlur={() => socket?.emit('presence:set', { statusNote: presenceNote })} />
          <button className="ghost people-toggle" onClick={() => setPeopleOpen(true)}>
            People ({onlineCount})
          </button>
          <span className="whoami">{user.username}</span>
          <button className="ghost" onClick={onLogout}>Sign out</button>
        </header>
        {activeRoom && activeRoom.kind !== 'direct' && <div className="room-tools"><span>Topic: </span><input value={topicDraft} maxLength={160} onChange={(e) => setTopicDraft(e.target.value)} placeholder="Set a room topic" /><button onClick={saveTopic}>Save</button>{activeRoom.pinnedMessages?.length > 0 && <span className="pinned-count">📌 {activeRoom.pinnedMessages.length} pinned</span>}</div>}
        <form className="search-bar" onSubmit={search}><input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="Words" aria-label="Search message text" /><input value={searchAuthor} onChange={(e) => setSearchAuthor(e.target.value)} placeholder="Sender" aria-label="Filter by sender" /><input type="date" value={searchDate} onChange={(e) => setSearchDate(e.target.value)} aria-label="Filter by date" /><select aria-label="Search room" value={searchRoomId} onChange={(e) => setSearchRoomId(e.target.value)}><option value="">All rooms</option>{rooms.map((room) => <option key={room.id} value={room.id}>{room.name}</option>)}</select><button disabled={searchText.trim().length < 2 && !searchAuthor && !searchDate}>Search</button>{searchResults && <button type="button" onClick={() => setSearchResults(null)}>Close</button>}</form>
        {searchError && <p className="error banner" role="alert">{searchError}</p>}
        {searchResults && <div className="search-results"><strong>{searchResults.length} results</strong>{searchResults.map((m) => <button key={m.id} onClick={() => { setActiveRoomId(m.roomId); setJumpMessage(m); setSearchResults(null); }}>{m.senderName}: {m.text || '📎 image'}</button>)}</div>}
        {loadError && <p className="error banner" role="alert">{loadError}</p>}
        <ChatWindow room={activeRoom} user={user} users={users} chat={chat} connected={connected} jumpMessage={jumpMessage} onJumped={() => setJumpMessage(null)} onRoomUpdated={(room) => setRooms((prev) => prev.map((item) => item.id === room.id ? room : item))} />
      </main>

      <UserList
        users={sortedUsers}
        currentUserId={user.id}
        open={peopleOpen}
        onClose={() => setPeopleOpen(false)}
        onStartDm={startDm}
      />
    </div>
  );
}
