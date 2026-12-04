# Roomtone

A real-time chat app built with React, Vite, Express, Socket.IO, and MongoDB.

## Features

- Password-backed sign-in and signed sessions
- Public rooms with live room creation and editable room topics
- Creator-only room controls (right-click or long-press): delete a room, clear its newest 5/15/25 messages, or clear all messages
- Private rooms can be created directly, stay hidden from other room lists, and enforce an allowlist for history and live-socket access
- Direct messages from the people list
- Persistent messages, image and file uploads (PNG, JPEG, GIF, WebP, PDF, TXT, CSV, ZIP up to 2 MB), and cursor-ready history API
- Emoji reactions, replies in a thread panel, and author-only message editing/deletion
- Read receipts for messages
- Room pins with a pinned-message strip
- Search by message text, sender, date, and room
- Online, away, and busy presence, custom status notes, and current-room activity
- Four persistent visual themes (Forest, Midnight, Lavender, Sunset) with animated message arrival
- @mentions with autocomplete, highlights, and mention-only notifications
- Per-room notification modes (all, mentions, or muted), browser alerts, and unread/mention badges that survive reloads
- Saved per-room and per-thread drafts
- Voice messages recorded from the microphone (up to 5 MB)
- Room creators can review the room's creator/allowlist membership and revoke allowed users from the room menu
- Typing indicators and online/offline presence

## Run locally

Requirements: Node.js 18+ and MongoDB. Set a long random `SESSION_SECRET` in `server/.env` before relying on private rooms. Existing username-only accounts set their password the first time they sign in after this update; coordinate that first sign-in if several people share an existing database.

```bash
# Server
cd server
npm install
cp .env.example .env
npm run dev

# In another terminal
cd client
npm install
npm run dev
```

Open http://localhost:5173. Use separate browser profiles to try multiple users. Configure `MONGODB_URI`, `CLIENT_ORIGIN`, and `VITE_SERVER_URL` for your environment.

## Notes

Image and file data is stored inline in MongoDB to keep this implementation self-contained; a deployed version should move uploads to object storage. Presence is held in one server's memory, so multi-instance deployment needs shared presence and a Socket.IO adapter.
