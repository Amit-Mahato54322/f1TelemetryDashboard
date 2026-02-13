(() => {
  const socket = io();

  const state = {
    username: '',
    currentRoom: null,
    rooms: new Map(),
  };

  const elements = {
    nameOverlay: document.getElementById('nameOverlay'),
    nameForm: document.getElementById('nameForm'),
    nameInput: document.getElementById('nameInput'),
    changeNameBtn: document.getElementById('changeNameBtn'),
    selfName: document.getElementById('selfName'),
    selfAvatar: document.getElementById('selfAvatar'),
    roomForm: document.getElementById('roomForm'),
    roomInput: document.getElementById('roomInput'),
    roomsList: document.getElementById('roomsList'),
    roomName: document.getElementById('roomName'),
    roomStatus: document.getElementById('roomStatus'),
    roomAvatar: document.getElementById('roomAvatar'),
    messages: document.getElementById('messages'),
    messageForm: document.getElementById('messageForm'),
    messageInput: document.getElementById('messageInput'),
    messageTemplate: document.getElementById('messageTemplate'),
    roomTemplate: document.getElementById('roomTemplate'),
  };

  const MAX_PREVIEW_LENGTH = 36;

  function formatTime(isoString) {
    if (!isoString) return '';
    const date = new Date(isoString);
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function avatarInitial(value) {
    return (value || '?').trim().charAt(0).toUpperCase() || '?';
  }

  function setUsername(name) {
    const clean = name.trim() || 'Guest';
    state.username = clean;
    elements.selfName.textContent = clean;
    elements.selfAvatar.textContent = avatarInitial(clean);
    localStorage.setItem('chat-username', clean);
    socket.emit('registerUser', clean);
  }

  function ensureUsername() {
    const cached = localStorage.getItem('chat-username');
    if (cached) {
      setUsername(cached);
      hideNameOverlay();
    } else {
      showNameOverlay();
    }
  }

  function showNameOverlay() {
    elements.nameOverlay.classList.add('name-overlay--visible');
    elements.nameInput.focus();
  }

  function hideNameOverlay() {
    elements.nameOverlay.classList.remove('name-overlay--visible');
  }

  function truncate(text, max) {
    if (!text) return '';
    return text.length > max ? `${text.slice(0, max - 1)}...` : text;
  }

  function renderRoomsList() {
    const fragment = document.createDocumentFragment();
    const rooms = Array.from(state.rooms.values()).sort((a, b) => {
      if (a.lastTimestamp && b.lastTimestamp) {
        return b.lastTimestamp - a.lastTimestamp;
      }
      if (a.lastTimestamp) return -1;
      if (b.lastTimestamp) return 1;
      return a.name.localeCompare(b.name);
    });

    rooms.forEach((room) => {
      const template = elements.roomTemplate.content.cloneNode(true);
      const button = template.querySelector('.rooms-list__button');
      const avatar = template.querySelector('.avatar');
      const nameEl = template.querySelector('.rooms-list__name');
      const lastEl = template.querySelector('.rooms-list__last');

      button.dataset.room = room.name;
      nameEl.textContent = room.name;
      avatar.textContent = avatarInitial(room.name);

      if (room.lastMessage) {
        const prefix = room.lastSender === state.username ? 'You: ' : '';
        lastEl.textContent = `${prefix}${truncate(room.lastMessage, MAX_PREVIEW_LENGTH)} - ${formatTime(
          room.lastTimestamp
        )}`;
      } else {
        lastEl.textContent = 'No messages yet';
      }

      if (state.currentRoom === room.name) {
        button.classList.add('rooms-list__button--active');
      } else if (room.unread > 0) {
        lastEl.textContent = `${room.unread} new message${room.unread > 1 ? 's' : ''}`;
      }

      button.addEventListener('click', () => joinRoom(room.name));
      fragment.appendChild(template);
    });

    elements.roomsList.replaceChildren(fragment);
  }

  function clearMessages() {
    elements.messages.textContent = '';
  }

  function appendMessage(message) {
    const node = elements.messageTemplate.content.cloneNode(true);
    const article = node.querySelector('.message');
    const bubble = node.querySelector('.message__bubble');
    const authorEl = node.querySelector('.message__author');
    const textEl = node.querySelector('.message__text');
    const timeEl = node.querySelector('.message__time');

    const isOwn = message.sender === state.username;
    if (isOwn) {
      article.classList.add('message--own');
    }

    authorEl.textContent = isOwn ? 'You' : message.sender;
    textEl.textContent = message.text;
    timeEl.textContent = formatTime(message.timestamp);

    bubble.dataset.id = message.id;
    elements.messages.appendChild(node);
    elements.messages.scrollTo({
      top: elements.messages.scrollHeight,
      behavior: 'smooth',
    });
  }

  function renderHistory(messages) {
    clearMessages();
    messages.forEach((msg) => appendMessage(msg));
  }

  function joinRoom(roomName) {
    const trimmed = roomName.trim();
    if (!trimmed) return;
    if (!state.username) {
      showNameOverlay();
      return;
    }
    if (state.currentRoom === trimmed) return;

    socket.emit('joinRoom', {
      roomName: trimmed,
      displayName: state.username,
    });
  }

  function markRoomRead(roomName) {
    const room = state.rooms.get(roomName);
    if (!room) return;
    room.unread = 0;
    state.rooms.set(roomName, room);
    renderRoomsList();
  }

  function handleRoomHistory({ room, messages }) {
    state.currentRoom = room;
    state.roomName = room;
    elements.roomName.textContent = room;
    elements.roomStatus.textContent = `${messages.length} message${messages.length === 1 ? '' : 's'}`;
    elements.roomAvatar.textContent = avatarInitial(room);
    elements.messageInput.disabled = false;
    elements.messageInput.focus();

    if (!state.rooms.has(room)) {
      state.rooms.set(room, {
        name: room,
        lastMessage: null,
        lastSender: null,
        lastTimestamp: null,
        unread: 0,
      });
    }

    renderHistory(messages);
    markRoomRead(room);
  }

  function updateRoomMetaFromMessage(message, isCurrentRoom) {
    if (!state.rooms.has(message.room)) {
      state.rooms.set(message.room, {
        name: message.room,
        lastMessage: null,
        lastSender: null,
        lastTimestamp: null,
        unread: 0,
      });
    }

    const room = state.rooms.get(message.room);
    room.lastMessage = message.text;
    room.lastSender = message.sender;
    room.lastTimestamp = new Date(message.timestamp).getTime();
    if (!isCurrentRoom && message.sender !== state.username) {
      room.unread = (room.unread || 0) + 1;
    } else if (isCurrentRoom) {
      room.unread = 0;
    }
    state.rooms.set(message.room, room);
    renderRoomsList();
  }

  // Event listeners
  elements.nameForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const name = elements.nameInput.value;
    if (!name.trim()) return;
    setUsername(name);
    hideNameOverlay();
    if (!state.currentRoom && state.rooms.size) {
      const firstRoom = state.rooms.values().next().value;
      if (firstRoom) joinRoom(firstRoom.name);
    }
  });

  elements.changeNameBtn.addEventListener('click', () => {
    elements.nameInput.value = state.username;
    showNameOverlay();
  });

  elements.roomForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const roomName = elements.roomInput.value;
    joinRoom(roomName);
    elements.roomInput.value = '';
  });

  elements.messageForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const text = elements.messageInput.value.trim();
    if (!text) return;
    if (!state.currentRoom) {
      elements.roomStatus.textContent = 'Please join a room first';
      return;
    }

    socket.emit('sendMessage', {
      room: state.currentRoom,
      text,
    });
    elements.messageInput.value = '';
  });

  // Socket events
  socket.on('roomsList', (rooms) => {
    const existing = new Set(state.rooms.keys());
    rooms.forEach((roomName) => {
      if (!state.rooms.has(roomName)) {
        state.rooms.set(roomName, {
          name: roomName,
          lastMessage: null,
          lastSender: null,
          lastTimestamp: null,
          unread: 0,
        });
      }
      existing.delete(roomName);
    });

    existing.forEach((roomName) => state.rooms.delete(roomName));
    renderRoomsList();
  });

  socket.on('roomHistory', handleRoomHistory);

  socket.on('message', (message) => {
    const isCurrentRoom = state.currentRoom === message.room;
    if (isCurrentRoom) {
      appendMessage(message);
      elements.roomStatus.textContent = `Last message at ${formatTime(message.timestamp)}`;
    }
    updateRoomMetaFromMessage(message, isCurrentRoom);
    if (isCurrentRoom) {
      markRoomRead(message.room);
    }
  });

  socket.on('systemMessage', (payload) => {
    const isCurrentRoom = state.currentRoom === payload.room;
    if (isCurrentRoom) {
      appendMessage({
        id: payload.id,
        room: payload.room,
        sender: payload.sender,
        text: payload.text,
        timestamp: payload.timestamp,
      });
      elements.roomStatus.textContent = `Last activity at ${formatTime(payload.timestamp)}`;
    }
    updateRoomMetaFromMessage(payload, isCurrentRoom);
    if (isCurrentRoom) {
      markRoomRead(payload.room);
    }
  });

  socket.on('connect', () => {
    if (state.username) {
      socket.emit('registerUser', state.username);
    }
  });

  ensureUsername();
  elements.messageInput.disabled = true;
})();
