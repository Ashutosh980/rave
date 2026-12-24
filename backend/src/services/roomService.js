const { generateRoomId, generateId, generateToken, tokensMatch } = require('../utils/idGenerator');
const { createDefaultPlaybackState } = require('../models/room');
const { MAX_CHAT_MESSAGES } = require('../config');
const { loadRoomsFromDisk, createSaver } = require('./roomPersistence');

/** @type {Map<string, import('../models/room').Room>} */
const rooms = loadRoomsFromDisk();

// After a restart no sockets are connected: clear stale socket IDs and start
// every room's idle clock now, so it gets a full grace period to be rejoined.
for (const room of rooms.values()) {
  for (const p of room.participants.values()) p.socketId = null;
  room.emptySince = Date.now();
}

/** Uppercased, trimmed room ID, or null if roomId isn't a string. */
function normalizeRoomId(roomId) {
  return typeof roomId === 'string' ? roomId.trim().toUpperCase() : null;
}

const saver = createSaver(rooms);

function persist() {
  saver.schedule();
}

/** Writes any pending room changes now. Call before the process exits. */
function flushRooms() {
  saver.flushSync();
}

function countConnected(room) {
  return Array.from(room.participants.values()).filter((p) => p.socketId).length;
}

/** Starts the idle clock if nobody is connected (keeps an earlier start). */
function updateEmptySince(room) {
  if (countConnected(room) > 0) {
    room.emptySince = null;
  } else if (!room.emptySince) {
    room.emptySince = Date.now();
  }
}

/**
 * Creates a new room with the given host username.
 * @param {string} hostUsername
 * @returns {{ room: import('../models/room').Room, hostId: string, hostToken: string }}
 */
function createRoom(hostUsername) {
  const roomId = generateRoomId();
  const hostId = generateId();

  const hostParticipant = {
    id: hostId,
    username: hostUsername.trim(),
    token: generateToken(),
    socketId: null,
    joinedAt: Date.now(),
  };

  const room = {
    id: roomId,
    hostId,
    hostUsername: hostParticipant.username,
    videoFilename: null,
    videoVersion: 0,
    participants: new Map([[hostId, hostParticipant]]),
    playbackState: createDefaultPlaybackState(),
    chatMessages: [],
    createdAt: Date.now(),
    // Nobody is connected until the host's socket joins.
    emptySince: Date.now(),
    liveStream: { active: false, source: null },
  };

  rooms.set(roomId, room);
  persist();
  return { room, hostId, hostToken: hostParticipant.token };
}

/** @param {string} roomId */
function getRoom(roomId) {
  const id = normalizeRoomId(roomId);
  return rooms.get(id) || null;
}

/**
 * @param {string} roomId
 * @param {string} username
 * @param {string} [existingParticipantId]
 * @param {string} [participantToken] Required to resume as existingParticipantId.
 * @returns {{ room, participant, isReconnect } | { error, message }}
 */
function joinRoom(roomId, username, existingParticipantId, participantToken) {
  const id = normalizeRoomId(roomId);
  const room = rooms.get(id);
  if (!room) {
    return { error: 'ROOM_NOT_FOUND', message: 'Room not found' };
  }

  if (existingParticipantId && room.participants.has(existingParticipantId)) {
    const participant = room.participants.get(existingParticipantId);

    if (!participant.token) {
      // Saved before tokens existed: issue one so the owner can resume.
      participant.token = generateToken();
    } else if (!tokensMatch(participantToken, participant.token)) {
      return { error: 'INVALID_TOKEN', message: 'Cannot resume this participant session' };
    }

    participant.username = username.trim();
    participant.joinedAt = Date.now();
    persist();
    return { room, participant, isReconnect: true };
  }

  const participant = {
    id: generateId(),
    username: username.trim(),
    token: generateToken(),
    socketId: null,
    joinedAt: Date.now(),
  };

  room.participants.set(participant.id, participant);
  persist();
  return { room, participant, isReconnect: false };
}

/**
 * @param {string} roomId
 * @param {string} participantId
 */
function leaveRoom(roomId, participantId) {
  const id = normalizeRoomId(roomId);
  const room = rooms.get(id);
  if (!room) return null;

  const participant = room.participants.get(participantId);
  if (!participant) return null;

  room.participants.delete(participantId);

  if (room.participants.size === 0) {
    rooms.delete(id);
    persist();
    return { room: null, participant, roomDeleted: true, hostChanged: false };
  }

  let hostChanged = false;
  if (participantId === room.hostId) {
    const nextHost = room.participants.values().next().value;
    room.hostId = nextHost.id;
    room.hostUsername = nextHost.username;
    hostChanged = true;
    if (room.liveStream?.active) {
      room.liveStream = { active: false, source: null };
    }
  }

  updateEmptySince(room);
  persist();
  return { room, participant, roomDeleted: false, hostChanged };
}

/** Mark participant offline on socket disconnect — room is kept alive. */
function markParticipantOffline(roomId, participantId) {
  const id = normalizeRoomId(roomId);
  const room = rooms.get(id);
  if (!room) return null;

  const participant = room.participants.get(participantId);
  if (!participant) return null;

  participant.socketId = null;
  updateEmptySince(room);
  persist();
  return { room, participant };
}

/** @param {string} roomId @param {string} participantId @param {string} socketId */
function bindSocket(roomId, participantId, socketId) {
  const id = normalizeRoomId(roomId);
  const room = rooms.get(id);
  if (!room) return null;
  const participant = room.participants.get(participantId);
  if (!participant) return null;
  participant.socketId = socketId;
  room.emptySince = null;
  persist();
  return participant;
}

/** @param {string} roomId @param {string} filename */
function setRoomVideo(roomId, filename) {
  const id = normalizeRoomId(roomId);
  const room = rooms.get(id);
  if (!room) return null;
  room.videoFilename = filename;
  room.videoVersion = Date.now();
  room.playbackState = createDefaultPlaybackState();
  persist();
  return room;
}

/**
 * @param {string} roomId
 * @param {string} username
 * @param {string} content
 */
function addChatMessage(roomId, username, content) {
  const id = normalizeRoomId(roomId);
  const room = rooms.get(id);
  if (!room) return null;

  const message = {
    id: generateId(),
    username,
    content: content.trim(),
    timestamp: Date.now(),
  };

  room.chatMessages.push(message);
  if (room.chatMessages.length > MAX_CHAT_MESSAGES) {
    room.chatMessages = room.chatMessages.slice(-MAX_CHAT_MESSAGES);
  }

  persist();
  return message;
}

function setLiveStream(roomId, active, source = null) {
  const id = normalizeRoomId(roomId);
  const room = rooms.get(id);
  if (!room) return null;
  room.liveStream = { active, source: active ? source : null };
  persist();
  return room.liveStream;
}

/** True if token belongs to the room's current host. */
function isHostToken(room, token) {
  const host = room.participants.get(room.hostId);
  return Boolean(host) && tokensMatch(token, host.token);
}

/**
 * Deletes rooms nobody has been connected to for at least ttlMs.
 * @returns {string[]} IDs of the deleted rooms
 */
function deleteIdleRooms(ttlMs, now = Date.now()) {
  const deleted = [];
  for (const [id, room] of rooms) {
    if (countConnected(room) > 0) continue;
    const idleSince = room.emptySince ?? room.createdAt;
    if (now - idleSince >= ttlMs) {
      rooms.delete(id);
      deleted.push(id);
    }
  }
  if (deleted.length > 0) persist();
  return deleted;
}

function getLiveStream(room) {
  return room.liveStream ?? { active: false, source: null };
}

/** Serializes room for API / socket responses (no internal maps). */
function serializeRoom(room, participantId) {
  const connected = Array.from(room.participants.values()).filter((p) => p.socketId);
  return {
    roomId: room.id,
    hostId: room.hostId,
    hostUsername: room.hostUsername,
    hasVideo: Boolean(room.videoFilename),
    videoUrl: room.videoFilename ? `/api/videos/${room.id}` : null,
    videoVersion: room.videoVersion ?? 0,
    participantCount: connected.length,
    isHost: participantId === room.hostId,
    participants: connected.map((p) => ({
      id: p.id,
      username: p.username,
      joinedAt: p.joinedAt,
    })),
    playbackState: { ...room.playbackState },
    chatMessages: [...room.chatMessages],
    createdAt: room.createdAt,
    liveStream: getLiveStream(room),
  };
}

/** Public room summary for GET without joining. */
function serializeRoomPublic(room) {
  return {
    roomId: room.id,
    hostUsername: room.hostUsername,
    hasVideo: Boolean(room.videoFilename),
    participantCount: countConnected(room),
    playbackState: { ...room.playbackState },
    createdAt: room.createdAt,
  };
}

module.exports = {
  rooms,
  persist,
  flushRooms,
  createRoom,
  getRoom,
  joinRoom,
  leaveRoom,
  markParticipantOffline,
  bindSocket,
  setRoomVideo,
  addChatMessage,
  serializeRoom,
  serializeRoomPublic,
  countConnected,
  normalizeRoomId,
  setLiveStream,
  getLiveStream,
  isHostToken,
  deleteIdleRooms,
};
