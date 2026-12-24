const { createRoom, getRoom, serializeRoomPublic } = require('../services/roomService');
const { MAX_USERNAME_LENGTH } = require('../config');

function createRoomHandler(req, res) {
  const { username } = req.body;

  if (!username || typeof username !== 'string' || !username.trim()) {
    return res.status(400).json({ error: 'VALIDATION_ERROR', message: 'username is required' });
  }
  if (username.trim().length > MAX_USERNAME_LENGTH) {
    return res.status(400).json({
      error: 'VALIDATION_ERROR',
      message: `username must be at most ${MAX_USERNAME_LENGTH} characters`,
    });
  }

  const { room, hostId, hostToken } = createRoom(username);
  return res.status(201).json({
    roomId: room.id,
    hostId,
    hostToken,
    hostUsername: room.hostUsername,
    createdAt: room.createdAt,
  });
}

function getRoomHandler(req, res) {
  const room = getRoom(req.params.id);
  if (!room) {
    return res.status(404).json({ error: 'ROOM_NOT_FOUND', message: 'Room not found' });
  }
  return res.json(serializeRoomPublic(room));
}

module.exports = { createRoomHandler, getRoomHandler };
