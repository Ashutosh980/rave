const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  createRoom,
  joinRoom,
  getRoom,
  bindSocket,
  markParticipantOffline,
  setRoomVideo,
} = require('../src/services/roomService');
const { sweep, deleteOrphanVideos } = require('../src/services/cleanupService');

const HOUR = 60 * 60 * 1000;

describe('cleanupService', () => {
  let dir;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rave-cleanup-')); });
  afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

  it('deletes a room that has been empty longer than the TTL', () => {
    const { room } = createRoom('Host');
    const { deletedRooms } = sweep({ ttlMs: HOUR, now: Date.now() + 2 * HOUR, storageDir: dir });
    assert.ok(deletedRooms.includes(room.id));
    assert.equal(getRoom(room.id), null);
  });

  it('keeps a room that has been empty for less than the TTL', () => {
    const { room } = createRoom('Host');
    sweep({ ttlMs: HOUR, now: Date.now() + HOUR / 2, storageDir: dir });
    assert.ok(getRoom(room.id));
  });

  it('never deletes a room with someone connected', () => {
    const { room, hostId } = createRoom('Host');
    bindSocket(room.id, hostId, 'socket-host');
    sweep({ ttlMs: HOUR, now: Date.now() + 10 * HOUR, storageDir: dir });
    assert.ok(getRoom(room.id));
    assert.equal(getRoom(room.id).emptySince, null);
  });

  it('starts the idle clock when the last participant disconnects', () => {
    const { room, hostId } = createRoom('Host');
    const guest = joinRoom(room.id, 'Guest');
    bindSocket(room.id, hostId, 'socket-host');
    bindSocket(room.id, guest.participant.id, 'socket-guest');

    markParticipantOffline(room.id, hostId);
    assert.equal(getRoom(room.id).emptySince, null);

    markParticipantOffline(room.id, guest.participant.id);
    assert.ok(getRoom(room.id).emptySince);
  });

  it('deletes video files whose room is gone, keeping live ones and uploads in progress', () => {
    const { room } = createRoom('Host');
    setRoomVideo(room.id, `${room.id}.mp4`);
    const files = {
      live: `${room.id}.mp4`,
      replaced: `${room.id}.webm`, // previous upload with another extension
      orphan: 'ZZZZ9999.mp4',
      upload: '0123456789abcdef0123456789abcdef', // multer temp file
      keep: '.gitkeep',
      roomsFile: 'rooms.json', // room state lives in this folder on Railway
      roomsTmp: 'rooms.json.tmp',
    };
    for (const name of Object.values(files)) fs.writeFileSync(path.join(dir, name), 'x');

    const deleted = deleteOrphanVideos(dir).sort();

    assert.deepEqual(deleted, [files.orphan, files.replaced].sort());
    assert.deepEqual(
      fs.readdirSync(dir).sort(),
      [files.keep, files.upload, files.live, files.roomsFile, files.roomsTmp].sort(),
    );
  });
});
