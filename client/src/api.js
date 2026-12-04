// All REST calls live here. Live messaging goes through socket.js instead.
export const SERVER_URL = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000';

async function request(path, options = {}) {
  let res;
  try {
    let token = '';
    try { token = JSON.parse(localStorage.getItem('roomtone:user') || 'null')?.token || ''; } catch { /* ignore invalid saved session */ }
    res = await fetch(`${SERVER_URL}/api${path}`, {
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      ...options,
    });
  } catch {
    throw new Error('Cannot reach the server. Is it running?');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

export const api = {
  login: (username, password) =>
    request('/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  getRooms: (userId) => request(`/rooms${userId ? `?userId=${encodeURIComponent(userId)}` : ''}`).then((d) => d.rooms),
  createRoom: (name, userId, isPrivate) =>
    request('/rooms', { method: 'POST', body: JSON.stringify({ name, userId, isPrivate }) }).then((d) => d.room),
  getMessages: (roomId, before, userId, parent) =>
    request(`/rooms/${roomId}/messages?${new URLSearchParams({ ...(before ? { before } : {}), ...(userId ? { userId } : {}), ...(parent ? { parent } : {}) })}`).then(
      (d) => d.messages
    ),
  search: (q, userId, roomId, author, date) => request(`/rooms/search?${new URLSearchParams({ q, userId, ...(roomId ? { roomId } : {}), ...(author ? { author } : {}), ...(date ? { date } : {}) })}`).then((d) => d.messages),
  startDm: (userId, otherUserId) => request(`/users/${userId}/dm/${otherUserId}`, { method: 'POST' }).then((d) => d.room),
  updateRoom: (roomId, body) => request(`/rooms/${roomId}`, { method: 'PATCH', body: JSON.stringify(body) }).then((d) => d.room),
  clearRoom: (roomId, userId, count) => request(`/rooms/${roomId}/clear`, { method: 'POST', body: JSON.stringify({ userId, count }) }),
  deleteRoom: (roomId, userId) => request(`/rooms/${roomId}?userId=${encodeURIComponent(userId)}`, { method: 'DELETE' }).then((d) => d.room),
  getRoomNotifications: (roomId) => request(`/users/me/notifications/${roomId}`).then((d) => d.mode),
  setRoomNotifications: (roomId, mode) => request(`/users/me/notifications/${roomId}`, { method: 'PATCH', body: JSON.stringify({ mode }) }).then((d) => d.mode),
  getUnread: () => request('/users/me/unread').then((d) => d.unread),
};
