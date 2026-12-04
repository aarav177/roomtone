import { useRef, useState } from 'react';
import { api } from '../api.js';

export default function RoomList({ rooms, activeId, onSelect, onCreated, currentUserId, users, onRoomAction, unread = {} }) {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [createPrivate, setCreatePrivate] = useState(false);
  const [menu, setMenu] = useState(null);
  const [inviteId, setInviteId] = useState('');
  const pressTimer = useRef(null);

  const create = async (e) => {
    e.preventDefault(); setError('');
    try { const room = await api.createRoom(name, currentUserId, createPrivate); setName(''); setCreatePrivate(false); onCreated(room); }
    catch (err) { setError(err.message); }
  };
  const openMenu = (room, x, y) => {
    if (room.creatorId !== currentUserId || room.kind === 'direct') return;
    setMenu({ room, x: Math.max(8, Math.min(x, window.innerWidth - 310)), y: Math.max(8, Math.min(y, window.innerHeight - 440)) });
  };
  const invoke = (action, value) => { onRoomAction(action, menu.room, value); setMenu(null); };

  return (
    <nav className="rooms" aria-label="Rooms">
      <h1 className="wordmark">Roomtone</h1>
      <ul className="room-list">
        {rooms.map((room) => <li key={room.id}>
          <button className={`room ${room.id === activeId ? 'active' : ''}`} aria-current={room.id === activeId ? 'true' : undefined}
            onClick={() => onSelect(room.id)}
            onContextMenu={(e) => { e.preventDefault(); openMenu(room, e.clientX, e.clientY); }}
            onTouchStart={(e) => { const touch = e.touches[0]; pressTimer.current = setTimeout(() => openMenu(room, touch.clientX, touch.clientY), 650); }}
            onTouchEnd={() => clearTimeout(pressTimer.current)} onTouchMove={() => clearTimeout(pressTimer.current)} onTouchCancel={() => clearTimeout(pressTimer.current)}>
            <span className="hash" aria-hidden="true">{room.kind === 'direct' ? '@' : room.isPrivate ? '🔒' : '#'}</span>
            {room.kind === 'direct' ? room.name.replace(/^@/, '') : room.name}
            {!!unread[room.id]?.count && <span className={`unread-badge ${unread[room.id]?.mentions ? 'has-mention' : ''}`}>{unread[room.id].count}</span>}
          </button>
        </li>)}
      </ul>
      <form className="new-room" onSubmit={create}>
        <label htmlFor="new-room" className="sr-only">New room name</label>
        <input id="new-room" placeholder="New room" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} />
        <label className="private-checkbox"><input type="checkbox" checked={createPrivate} onChange={(e) => setCreatePrivate(e.target.checked)} />Private</label>
        <button disabled={name.trim().length < 2}>Add</button>
        {error && <p className="error on-dark" role="alert">{error}</p>}
      </form>
      {menu && <div className="room-menu-backdrop" onClick={() => setMenu(null)}>
        <section className="room-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.preventDefault()} aria-label={`Manage ${menu.room.name}`}>
          <header><strong>Manage #{menu.room.name}</strong><button onClick={() => setMenu(null)} aria-label="Close room menu">×</button></header>
          <small>Creator: {users.find((person) => person.id === menu.room.creatorId)?.username || 'you'} · {menu.room.allowedUsers?.length || 0} allowed members</small>
          <button className="menu-toggle" onClick={() => invoke('privacy', !menu.room.isPrivate)}>{menu.room.isPrivate ? '🔒 Make room public' : '🔐 Make room private'}</button>
          <div className="invite-row"><select aria-label="Choose a person to allow" value={inviteId} onChange={(e) => setInviteId(e.target.value)}><option value="">Allow someone…</option>{users.filter((u) => u.id !== currentUserId && !menu.room.allowedUsers?.includes(u.id)).map((u) => <option key={u.id} value={u.id}>{u.username}</option>)}</select><button disabled={!inviteId} onClick={() => { invoke('allow', inviteId); setInviteId(''); }}>Add</button></div>
          {!!menu.room.allowedUsers?.length && <div className="allowed-list"><small>People allowed</small>{menu.room.allowedUsers.map((id) => { const person = users.find((u) => u.id === id); return <button key={id} onClick={() => invoke('remove', id)}>{person?.username || 'User'} <span>×</span></button>; })}</div>}
          <div className="menu-divider" />
          <small>Clear newest messages</small>
          {[5, 15, 25].map((count) => <button key={count} onClick={() => invoke('clear', count)}>Clear last {count} messages</button>)}
          <button className="danger-action" onClick={() => invoke('clear', 0)}>Clear all messages</button>
          <div className="menu-divider" />
          <button className="danger-action" onClick={() => invoke('delete')}>Delete room…</button>
        </section>
      </div>}
    </nav>
  );
}
