import { formatLastSeen } from '../time.js';

function Person({ user, isYou, onStartDm }) {
  return (
    <li className="person">
      <span className={`dot ${user.isOnline ? 'on' : 'off'}`} aria-hidden="true" />
      <span className="person-text">
        <span className="person-name">
          {user.username}
          {isYou && <span className="you"> (you)</span>}
        </span>
        {user.statusNote && <span className="seen">{user.statusNote}</span>}
        {user.currentRoom && <span className="seen">In {user.currentRoom.startsWith('@') ? 'DM with ' : '#'}{user.currentRoom}</span>}
        {!user.statusNote && !user.currentRoom && <span className="seen">{user.status === 'away' ? 'Away' : user.status === 'busy' ? 'Busy' : !user.isOnline ? formatLastSeen(user.lastSeen) : 'Online'}</span>}
      </span>
      <span className="sr-only">{user.isOnline ? 'online' : 'offline'}</span>
      {!isYou && <button className="mini-action" onClick={() => onStartDm(user)} aria-label={`Message ${user.username}`}>Message</button>}
    </li>
  );
}

export default function UserList({ users, currentUserId, open, onClose, onStartDm }) {
  const online = users.filter((u) => u.isOnline);
  const offline = users.filter((u) => !u.isOnline);

  return (
    <aside className={`people ${open ? 'open' : ''}`} aria-label="People">
      <div className="people-head">
        <h2>Online now <span className="count">{online.length}</span></h2>
        <button className="ghost close-people" onClick={onClose}>Close</button>
      </div>
      <ul className="person-list">
        {online.map((u) => (
          <Person key={u.id} user={u} isYou={u.id === currentUserId} onStartDm={onStartDm} />
        ))}
      </ul>
      {offline.length > 0 && (
        <>
          <h2 className="offline-title">Offline</h2>
          <ul className="person-list">
            {offline.map((u) => (
            <Person key={u.id} user={u} isYou={u.id === currentUserId} onStartDm={onStartDm} />
            ))}
          </ul>
        </>
      )}
    </aside>
  );
}
