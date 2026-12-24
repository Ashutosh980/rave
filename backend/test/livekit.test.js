const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rave-livekit-'));
process.env.VIDEO_STORAGE_DIR = path.join(tmp, 'videos');
process.env.ROOMS_FILE = path.join(tmp, 'rooms.json');
process.env.LIVEKIT_URL = 'wss://rave-test.livekit.cloud';
process.env.LIVEKIT_API_KEY = 'APIkey123';
process.env.LIVEKIT_API_SECRET = 'a-long-enough-test-secret-0123456789';

const { TokenVerifier } = require('livekit-server-sdk');
const {
  createLiveKitToken,
  isLiveKitConfigured,
  describeLiveKitConfig,
} = require('../src/services/livekitService');
const { registerSocketHandlers } = require('../src/sockets/roomHandlers');
const { registerWebRtcHandlers } = require('../src/sockets/webrtcHandlers');
const { createRoom, getRoom } = require('../src/services/roomService');

const verifier = new TokenVerifier(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET);

describe('livekitService', () => {
  it('needs all three settings', () => {
    assert.equal(isLiveKitConfigured({ url: 'wss://x', apiKey: 'k', apiSecret: 's' }), true);
    assert.equal(isLiveKitConfigured({ url: 'wss://x', apiKey: 'k', apiSecret: '' }), false);
    assert.match(describeLiveKitConfig({ url: '', apiKey: '', apiSecret: '' }), /not configured/);
  });

  it('never prints the key or secret', () => {
    const line = describeLiveKitConfig();
    assert.ok(!line.includes(process.env.LIVEKIT_API_KEY));
    assert.ok(!line.includes(process.env.LIVEKIT_API_SECRET));
  });

  it('lets the host publish camera or screen to the room', async () => {
    const { url, token, roomName } = await createLiveKitToken({
      roomId: 'ABCD1234', participantId: 'h1', username: 'Host', isHost: true,
    });
    const claims = await verifier.verify(token);
    assert.equal(url, 'wss://rave-test.livekit.cloud');
    assert.equal(roomName, 'rave-ABCD1234');
    assert.equal(claims.sub, 'h1');
    assert.equal(claims.name, 'Host');
    assert.equal(claims.video.room, 'rave-ABCD1234');
    assert.equal(claims.video.canPublish, true);
    assert.deepEqual(claims.video.canPublishSources, ['camera', 'screen_share']);
    assert.ok(claims.exp - claims.nbf <= 15 * 60);
  });

  it('lets viewers watch but not publish', async () => {
    const { token } = await createLiveKitToken({
      roomId: 'ABCD1234', participantId: 'v1', username: 'Viewer', isHost: false,
    });
    const claims = await verifier.verify(token);
    assert.equal(claims.video.canSubscribe, true);
    assert.equal(claims.video.canPublish, false);
    assert.equal(claims.video.canPublishData, false);
  });

  it('refuses to create a token when LiveKit is not configured', async () => {
    await assert.rejects(
      createLiveKitToken(
        { roomId: 'A', participantId: 'p', username: 'u', isHost: true },
        { url: '', apiKey: '', apiSecret: '' },
      ),
      /not configured/,
    );
  });
});

/** Minimal server-side socket stand-in (no rate limiting middleware). */
function fakeSocket() {
  const handlers = {};
  const emitted = [];
  return {
    id: `s-${Math.random()}`,
    emitted,
    on: (event, fn) => { handlers[event] = fn; },
    emit: (event, payload) => emitted.push([event, payload]),
    join: () => {},
    to: () => ({ emit: () => {} }),
    call: (event, ...args) => handlers[event](...args),
  };
}

function connect(io) {
  const socket = fakeSocket();
  registerSocketHandlers(io, socket);
  registerWebRtcHandlers(io, socket);
  return socket;
}

function ack(socket, event, payload = {}) {
  return new Promise((resolve) => { socket.call(event, payload, resolve); });
}

describe('get_livekit_token and live_stream_start', () => {
  const broadcasts = [];
  const io = { to: () => ({ emit: (event, payload) => broadcasts.push([event, payload]) }) };

  it('refuses sockets that have not joined a room', async () => {
    const reply = await ack(connect(io), 'get_livekit_token');
    assert.equal(reply.code, 'NOT_IN_ROOM');
  });

  it('gives the host a publishing token and a viewer a watch-only one', async () => {
    const { room, hostId, hostToken } = createRoom('Host');
    const host = connect(io);
    await ack(host, 'join_room', {
      roomId: room.id, username: 'Host', participantId: hostId, participantToken: hostToken,
    });
    const viewer = connect(io);
    await ack(viewer, 'join_room', { roomId: room.id, username: 'Viewer' });

    const hostReply = await ack(host, 'get_livekit_token');
    const viewerReply = await ack(viewer, 'get_livekit_token');

    assert.equal(hostReply.ok, true);
    assert.equal((await verifier.verify(hostReply.token)).video.canPublish, true);
    assert.equal(viewerReply.ok, true);
    assert.equal((await verifier.verify(viewerReply.token)).video.canPublish, false);
    assert.equal(hostReply.roomName, viewerReply.roomName);
  });

  it('marks the room live and tells everyone when the host starts', async () => {
    const { room, hostId, hostToken } = createRoom('Host');
    const host = connect(io);
    await ack(host, 'join_room', {
      roomId: room.id, username: 'Host', participantId: hostId, participantToken: hostToken,
    });

    broadcasts.length = 0;
    host.call('live_stream_start', { source: 'screen' });

    assert.deepEqual(getRoom(room.id).liveStream, { active: true, source: 'screen' });
    assert.deepEqual(broadcasts.at(-1), ['live_stream_available', { hostId, source: 'screen' }]);
  });

  it('does not let a viewer start a stream', async () => {
    const { room } = createRoom('Host');
    const viewer = connect(io);
    await ack(viewer, 'join_room', { roomId: room.id, username: 'Viewer' });
    viewer.call('live_stream_start', { source: 'camera' });
    assert.equal(viewer.emitted.at(-1)[1].code, 'NOT_HOST');
    assert.equal(getRoom(room.id).liveStream.active, false);
  });
});
