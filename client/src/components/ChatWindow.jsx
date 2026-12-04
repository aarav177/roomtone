import { useEffect, useRef, useState } from 'react';
import { formatDay, formatTime } from '../time.js';
import { api } from '../api.js';

const EMOJIS = ['👍', '❤️', '😂', '🎉', '😮', '😢'];

function withMentions(text) {
  return text.split(/(@[a-zA-Z0-9_]{2,20})/g).map((part, index) => part.startsWith('@') ? <mark className="mention-highlight" key={index}>{part}</mark> : part);
}

function typingLabel(names) {
  if (!names.length) return '';
  if (names.length === 1) return `${names[0]} is typing...`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are typing...`;
  return 'Several people are typing...';
}

export default function ChatWindow({ room, user, chat, connected, jumpMessage, onJumped, onRoomUpdated, users = [] }) {
  const { messages, typing, loading, error, send, setTypingState, action, thread, threadMessages, openThread, closeThread } = chat;
  const [text, setText] = useState('');
  const [sendError, setSendError] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [mentionSearch, setMentionSearch] = useState(null);
  const [recording, setRecording] = useState(false);
  const listRef = useRef(null);
  const stickToBottom = useRef(true);
  const typingTimer = useRef(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const draftKey = `roomtone:draft:${user.id}:${room?.id || 'none'}:${thread?.id || 'room'}`;

  useEffect(() => { const el = listRef.current; if (el && stickToBottom.current) el.scrollTop = el.scrollHeight; }, [messages, room?.id]);
  useEffect(() => { setText(localStorage.getItem(draftKey) || ''); setAttachment(null); setSendError(''); }, [draftKey]);
  useEffect(() => () => {
    if (recorderRef.current?.state === 'recording') recorderRef.current.stop();
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);
  useEffect(() => {
    if (!room || !jumpMessage || jumpMessage.roomId !== room.id || jumpMessage.parentMessageId) return;
    chat.loadAroundMessage(jumpMessage); onJumped?.();
  }, [room?.id, jumpMessage?.id]);

  const onScroll = () => { const el = listRef.current; stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; };
  const onChange = (e) => {
    const value = e.target.value;
    setText(value); localStorage.setItem(draftKey, value);
    const match = value.match(/(?:^|\s)@([a-zA-Z0-9_]*)$/);
    setMentionSearch(match ? match[1].toLowerCase() : null);
    setTypingState(true); clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => setTypingState(false), 1500);
  };
  const chooseFile = async (file) => {
    if (!file) return;
    const audio = file.type.startsWith('audio/');
    if (file.size > (audio ? 5 : 2) * 1024 * 1024 || !['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'text/csv', 'application/zip', 'application/x-zip-compressed', 'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'].includes(file.type)) {
      setSendError('Choose a supported image/file up to 2 MB or audio file up to 5 MB.'); return;
    }
    const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(file); });
    setAttachment({ name: file.name, type: file.type, data }); setSendError('');
  };
  const submit = async (e) => {
    e?.preventDefault(); const value = text.trim(); if (!value && !attachment) return;
    clearTimeout(typingTimer.current); setTypingState(false); stickToBottom.current = true;
    const result = await send(value, attachment, thread?.id);
    if (result?.ok) { setText(''); localStorage.removeItem(draftKey); setAttachment(null); setSendError(''); }
    else setSendError(result?.error || 'Message not sent.');
  };
  const insertMention = (username) => {
    const next = text.replace(/(^|\s)@[a-zA-Z0-9_]*$/, (_, prefix) => `${prefix}@${username} `);
    setText(next); localStorage.setItem(draftKey, next); setMentionSearch(null);
  };
  const toggleRecording = async () => {
    if (recording) { recorderRef.current?.stop(); setRecording(false); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { setSendError('Voice recording is not supported by this browser.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4'].find((type) => MediaRecorder.isTypeSupported(type));
      if (!mimeType) throw new Error('This browser cannot record a supported voice format.');
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        const type = mimeType.startsWith('audio/ogg') ? 'audio/ogg' : mimeType.startsWith('audio/mp4') ? 'audio/mp4' : 'audio/webm';
        const blob = new Blob(chunks, { type });
        if (blob.size > 5 * 1024 * 1024) { setSendError('Voice clips must be under 5 MB.'); return; }
        const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
        setAttachment({ name: `voice-${Date.now()}.${type === 'audio/ogg' ? 'ogg' : type === 'audio/mp4' ? 'm4a' : 'webm'}`, type, data });
        setSendError('');
      };
      recorderRef.current = recorder; recorder.start(); setRecording(true); setSendError('');
    } catch (err) { streamRef.current?.getTracks().forEach((track) => track.stop()); setSendError(err.message || 'Could not access the microphone.'); }
  };
  const onKeyDown = (e) => { if (e.key === 'Enter' && !e.shiftKey) submit(e); };
  const edit = async (message) => {
    const next = window.prompt('Edit your message', message.text);
    if (next === null) return;
    const result = await action('edit', { messageId: message.id, text: next });
    if (!result.ok) setSendError(result.error);
  };
  const runAction = async (name, payload) => {
    const result = await action(name, payload);
    if (!result.ok) setSendError(result.error);
  };
  const pin = async (message) => {
    try { onRoomUpdated(await api.updateRoom(room.id, { pinMessageId: message.id })); }
    catch (err) { setSendError(err.message); }
  };

  if (!room) return <div className="empty">Choose a room to start chatting.</div>;
  let lastDay = '';
  const typingNames = Object.values(typing);
  const renderMessage = (msg) => {
    const mine = msg.senderId === user.id;
    const counts = (msg.reactions || []).reduce((acc, reaction) => { (acc[reaction.emoji] ||= []).push(reaction); return acc; }, {});
    return <article id={`message-${msg.id}`} key={msg.id} className={`msg ${mine ? 'mine' : ''} ${msg.deletedAt ? 'deleted' : ''}`}>
      <header>{!mine && <span className="author">{msg.senderName}</span>}<time dateTime={new Date(msg.createdAt).toISOString()}>{formatTime(msg.createdAt)}</time></header>
      {msg.deletedAt ? <p><em>Message deleted</em></p> : <>
        {msg.text && <p>{withMentions(msg.text)}{msg.editedAt && <small className="edited"> (edited)</small>}</p>}
        {msg.attachment && (msg.attachment.type.startsWith('image/') ? <a href={msg.attachment.data} target="_blank" rel="noreferrer"><img className="attachment-image" src={msg.attachment.data} alt={msg.attachment.name} /></a> : msg.attachment.type.startsWith('audio/') ? <audio controls src={msg.attachment.data} /> : <a className="file-attachment" href={msg.attachment.data} download={msg.attachment.name}>📎 {msg.attachment.name}</a>)}
      </>}
      {!!Object.keys(counts).length && <div className="reactions">{Object.entries(counts).map(([emoji, list]) => <button key={emoji} onClick={() => runAction('react', { messageId: msg.id, emoji })}>{emoji} {list.length}</button>)}</div>}
      {!msg.deletedAt && <div className="message-actions">
        {EMOJIS.map((emoji) => <button key={emoji} title={`React ${emoji}`} onClick={() => runAction('react', { messageId: msg.id, emoji })}>{emoji}</button>)}
        <button onClick={() => openThread(msg)}>↩ Reply{msg.replyCount ? ` (${msg.replyCount})` : ''}</button>
        {room.kind !== 'direct' && <button onClick={() => pin(msg)} title="Pin or unpin message">📌</button>}
        {mine && <><button onClick={() => edit(msg)}>Edit</button><button onClick={() => runAction('delete', { messageId: msg.id })}>Delete</button></>}
      </div>}
      {mine && msg.readBy?.some((r) => r.userId !== user.id) && <small className="read-receipt">Seen by {msg.readBy.filter((r) => r.userId !== user.id).map((r) => r.username).join(', ')}</small>}
    </article>;
  };

  return <div className="window">
    {room.kind !== 'direct' && room.pinnedMessages?.length > 0 && <div className="pinned-strip"><strong>📌 Pinned</strong>{room.pinnedMessages.map((item) => typeof item === 'string' ? null : <button key={item.id} onClick={() => chat.loadAroundMessage({ ...item, roomId: room.id })}>{item.senderName}: {item.text}</button>)}</div>}
    <div className="messages" ref={listRef} onScroll={onScroll} role="log" aria-live="polite" aria-label={`Messages in ${room.name}`}>
      {loading && <p className="notice">Loading messages...</p>}
      {!loading && messages.length === 0 && <p className="notice">No messages in {room.kind === 'direct' ? room.name : `#${room.name}`} yet. Say hello.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {messages.map((msg) => { const day = formatDay(msg.createdAt); const showDay = day !== lastDay; lastDay = day; return <div key={msg.id}>{showDay && <div className="day">{day}</div>}{renderMessage(msg)}</div>; })}
    </div>
    {thread && <aside className="thread-panel"><header><strong>Thread</strong><button className="ghost" onClick={closeThread}>Close</button></header><p className="thread-parent">{thread.senderName}: {thread.text || '📎 image'}</p><div className="thread-messages">{threadMessages.map(renderMessage)}</div></aside>}
    <div className="typing" aria-live="polite">{typingLabel(typingNames)}</div>
    {thread && <div className="replying">Replying to {thread.senderName}<button onClick={closeThread}>Cancel</button></div>}
    {attachment && <div className="attachment-preview">{attachment.type.startsWith('image/') ? <img src={attachment.data} alt="Selected upload preview" /> : <span aria-hidden="true">{attachment.type.startsWith('audio/') ? '🎙️' : '📎'}</span>}<span>{attachment.name}</span><button onClick={() => setAttachment(null)}>Remove</button></div>}
    <form className="composer" onSubmit={submit}>
      {mentionSearch !== null && <div className="mention-suggestions">{users.filter((person) => person.username.toLowerCase().startsWith(mentionSearch) && person.id !== user.id).slice(0, 5).map((person) => <button type="button" key={person.id} onClick={() => insertMention(person.username)}>@{person.username}</button>)}</div>}
      <label className="upload-button" title="Attach an image or file">＋<input type="file" accept="image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,text/csv,application/zip,application/x-zip-compressed,audio/webm,audio/ogg,audio/mp4,audio/mpeg" onChange={(e) => chooseFile(e.target.files?.[0])} /></label>
      <button className={`voice-button ${recording ? 'recording' : ''}`} type="button" onClick={toggleRecording} aria-label={recording ? 'Stop voice recording' : 'Record a voice message'}>{recording ? '■' : '🎙️'}</button>
      <label htmlFor="composer" className="sr-only">Message {room.kind === 'direct' ? room.name : `#${room.name}`}</label>
      <textarea id="composer" rows={1} value={text} onChange={onChange} onKeyDown={onKeyDown} placeholder={connected ? `Message ${room.kind === 'direct' ? room.name : `#${room.name}`}` : 'Reconnecting...'} maxLength={1000} />
      <button className="primary" disabled={!connected || (!text.trim() && !attachment)}>Send</button>
    </form>
    {sendError && <p className="error composer-error" role="alert">{sendError}</p>}
  </div>;
}
