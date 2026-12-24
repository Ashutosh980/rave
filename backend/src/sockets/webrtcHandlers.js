const { getSocketContext } = require('./roomHandlers');
const { getRoom, setLiveStream } = require('../services/roomService');
const { createLiveKitToken, isLiveKitConfigured } = require('../services/livekitService');

/**
 * Live streaming signaling. Video goes through LiveKit, never through this
 * server: the host publishes once to a LiveKit room and LiveKit forwards it
 * to every viewer. This server tracks whether the host is live and hands
 * each participant a LiveKit token (publish rights for the host only).
 * See docs/LIVE_STREAM.md.
 */
function registerWebRtcHandlers(io, socket) {
  socket.on('get_livekit_token', async (_payload, ack) => {
    if (typeof ack !== 'function') return;
    const ctx = getSocketContext(socket);
    if (!ctx) {
      ack({ ok: false, code: 'NOT_IN_ROOM', message: 'Join a room first' });
      return;
    }
    const room = getRoom(ctx.roomId);
    if (!room) {
      ack({ ok: false, code: 'ROOM_NOT_FOUND', message: 'Room not found' });
      return;
    }
    if (!isLiveKitConfigured()) {
      ack({ ok: false, code: 'LIVE_STREAM_UNAVAILABLE', message: 'Live streaming is not set up on this server' });
      return;
    }
    try {
      const result = await createLiveKitToken({
        roomId: room.id,
        participantId: ctx.participantId,
        username: ctx.username,
        isHost: room.hostId === ctx.participantId,
      });
      ack({ ok: true, ...result });
    } catch (err) {
      console.error('Failed to create LiveKit token:', err.message);
      ack({ ok: false, code: 'LIVE_STREAM_UNAVAILABLE', message: 'Could not start live streaming' });
    }
  });

  socket.on('live_stream_start', (payload) => {
    const ctx = getSocketContext(socket);
    if (!ctx) return;

    const room = getRoom(ctx.roomId);
    if (!room || room.hostId !== ctx.participantId) {
      socket.emit('error', { code: 'NOT_HOST', message: 'Only the host can start a live stream' });
      return;
    }
    if (!isLiveKitConfigured()) {
      socket.emit('error', { code: 'LIVE_STREAM_UNAVAILABLE', message: 'Live streaming is not set up on this server' });
      return;
    }

    const source = payload?.source === 'screen' ? 'screen' : 'camera';
    setLiveStream(ctx.roomId, true, source);
    io.to(ctx.roomId).emit('live_stream_available', {
      hostId: ctx.participantId,
      source,
    });
  });

  socket.on('live_stream_stop', () => {
    const ctx = getSocketContext(socket);
    if (!ctx) return;

    const room = getRoom(ctx.roomId);
    if (!room || room.hostId !== ctx.participantId) return;

    setLiveStream(ctx.roomId, false);
    io.to(ctx.roomId).emit('live_stream_ended', { hostId: ctx.participantId });
  });
}

module.exports = { registerWebRtcHandlers };
