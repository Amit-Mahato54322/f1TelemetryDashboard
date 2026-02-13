const path = require('path');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const MAX_MESSAGES_PER_ROOM = 200;

const rooms = new Map();

app.use(express.static(path.join(__dirname)));

app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

function ensureRoom(roomName) {
  if (!rooms.has(roomName)) {
    rooms.set(roomName, { name: roomName, messages: [] });
  }
  return rooms.get(roomName);
}

function getRoomNames() {
  return Array.from(rooms.keys());
}

function createMessage({ room, sender, text }) {
  return {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    room,
    sender,
    text,
    timestamp: new Date().toISOString(),
  };
}

function broadcastSystemMessage(roomName, text) {
  const message = createMessage({ room: roomName, sender: 'System', text });
  io.to(roomName).emit('systemMessage', message);
}

io.on('connection', (socket) => {
  socket.data.username = `Guest-${Math.floor(Math.random() * 900 + 100)}`;

  socket.emit('roomsList', getRoomNames());

  socket.on('registerUser', (name) => {
    const clean = typeof name === 'string' ? name.trim() : '';
    socket.data.username = clean || socket.data.username;
  });

  socket.on('joinRoom', (payload = {}) => {
    const { roomName, displayName } = payload;
    const room = typeof roomName === 'string' ? roomName.trim() : '';
    if (!room) return;

    if (displayName && typeof displayName === 'string' && displayName.trim()) {
      socket.data.username = displayName.trim();
    }

    const roomState = ensureRoom(room);
    socket.join(room);

    socket.emit('roomHistory', {
      room: roomState.name,
      messages: roomState.messages,
    });

    io.emit('roomsList', getRoomNames());
    broadcastSystemMessage(roomState.name, `${socket.data.username} joined the chat`);
  });

  socket.on('sendMessage', (payload = {}) => {
    const { room, text } = payload;
    const roomName = typeof room === 'string' ? room.trim() : '';
    const messageText = typeof text === 'string' ? text.trim() : '';

    if (!roomName || !messageText) return;
    if (!rooms.has(roomName)) ensureRoom(roomName);

    const message = createMessage({
      room: roomName,
      sender: socket.data.username,
      text: messageText,
    });

    const roomState = ensureRoom(roomName);
    roomState.messages.push(message);
    if (roomState.messages.length > MAX_MESSAGES_PER_ROOM) {
      roomState.messages.splice(0, roomState.messages.length - MAX_MESSAGES_PER_ROOM);
    }

    io.to(roomName).emit('message', message);
  });

  socket.on('disconnecting', () => {
    for (const roomName of socket.rooms) {
      if (roomName === socket.id) continue;
      broadcastSystemMessage(roomName, `${socket.data.username} left the chat`);
    }
  });
});

server.listen(PORT, () => {
  console.log(`Realtime chat server running on http://localhost:${PORT}`);
});
