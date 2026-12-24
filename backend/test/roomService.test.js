const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  createRoom,
  joinRoom,
  leaveRoom,
  getRoom,
  bindSocket,
  isHostToken,
  serializeRoom,
} = require('../src/services/roomService');

describe('roomService', () => {
  describe('joinRoom', () => {
    it('creates a new participant when joining without existing id', () => {
      const { room } = createRoom('Alice');
      const result = joinRoom(room.id, 'Bob');

      assert.ok(!result.error);
      assert.equal(result.isReconnect, false);
      assert.equal(getRoom(room.id).participants.size, 2);
    });

    it('reconnects an existing participant with its token', () => {
      const { room, hostId, hostToken } = createRoom('Alice');
      const first = joinRoom(room.id, 'Alice', hostId, hostToken);

      assert.equal(first.isReconnect, true);
      assert.equal(first.participant.id, hostId);
    });

    it('refuses to resume a participant without the right token', () => {
      const { room, hostId } = createRoom('Alice');

      assert.equal(joinRoom(room.id, 'Mallory', hostId).error, 'INVALID_TOKEN');
      assert.equal(joinRoom(room.id, 'Mallory', hostId, 'wrong').error, 'INVALID_TOKEN');
      assert.equal(getRoom(room.id).participants.get(hostId).username, 'Alice');
    });

    it('issues a token to a participant saved before tokens existed', () => {
      const { room, hostId } = createRoom('Alice');
      delete getRoom(room.id).participants.get(hostId).token;

      const result = joinRoom(room.id, 'Alice', hostId);
      assert.equal(result.isReconnect, true);
      assert.ok(result.participant.token);
    });

    it('gives each participant a distinct token', () => {
      const { room, hostToken } = createRoom('Alice');
      const guest = joinRoom(room.id, 'Bob');
      assert.ok(guest.participant.token);
      assert.notEqual(guest.participant.token, hostToken);
    });

    it('returns error for unknown room', () => {
      const result = joinRoom('NOTAROOM', 'Bob');
      assert.equal(result.error, 'ROOM_NOT_FOUND');
    });
  });

  describe('tokens', () => {
    it('isHostToken accepts only the current host token', () => {
      const { room, hostToken } = createRoom('Host');
      const guest = joinRoom(room.id, 'Guest');

      assert.equal(isHostToken(room, hostToken), true);
      assert.equal(isHostToken(room, guest.participant.token), false);
      assert.equal(isHostToken(room, undefined), false);
    });

    it('never includes tokens in serialized room state', () => {
      const { room, hostId, hostToken } = createRoom('Host');
      bindSocket(room.id, hostId, 'socket-host');
      const json = JSON.stringify(serializeRoom(room, hostId));
      assert.ok(!json.includes(hostToken));
    });
  });

  describe('leaveRoom host migration', () => {
    it('promotes next participant when host leaves', () => {
      const { room, hostId } = createRoom('Host');
      const guest = joinRoom(room.id, 'Guest');
      bindSocket(room.id, hostId, 'socket-host');
      bindSocket(room.id, guest.participant.id, 'socket-guest');

      const result = leaveRoom(room.id, hostId);

      assert.equal(result.hostChanged, true);
      assert.equal(result.roomDeleted, false);
      assert.equal(getRoom(room.id).hostId, guest.participant.id);
      assert.equal(getRoom(room.id).hostUsername, 'Guest');
      assert.equal(getRoom(room.id).participants.size, 1);
    });

    it('deletes room when last participant leaves', () => {
      const { room, hostId } = createRoom('Solo');
      const result = leaveRoom(room.id, hostId);

      assert.equal(result.roomDeleted, true);
      assert.equal(getRoom(room.id), null);
    });
  });
});
