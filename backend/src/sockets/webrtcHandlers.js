const { getSocketContext } = require('./roomHandlers');
const { getRoom, setLiveStream } = require('../services/roomService');
const { getIceServers } = require('../services/iceService');

/**
 * Live streaming signaling. The server never handles media: it tracks
 * whether the host is live, hands out STUN/TURN servers, and relays WebRTC
 * offers, answers and ICE candidates between two participants in the same
 * room. See docs/LIVE_STREAM.md.
 */
function registerWebRtcHandlers(io, socket) {
  // STUN/TURN servers for a peer connection. Only for sockets that have
  // joined a room, so TURN credentials aren't handed to anyone who connects.
  socket.on('get_ice_servers', (_payload, ack) => {
    if (typeof ack !== 'function') return;
    const ctx = getSocketContext(socket);
    if (!ctx) {
      ack({ ok: false, code: 'NOT_IN_ROOM', message: 'Join a room first' });
      return;
    }
    ack({ ok: true, ...getIceServers(ctx.participantId) });
  });

  socket.on('live_stream_start', (payload) => {
    const ctx = getSocketContext(socket);
    if (!ctx) return;

    const room = getRoom(ctx.roomId);
    if (!room || room.hostId !== ctx.participantId) {
      socket.emit('error', { code: 'NOT_HOST', message: 'Only the host can start a live stream' });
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

  const relayEvents = ['webrtc_offer', 'webrtc_answer', 'webrtc_ice_candidate'];

  for (const event of relayEvents) {
    socket.on(event, (payload) => {
      const ctx = getSocketContext(socket);
      if (!ctx) return;

      const toParticipantId = payload?.toParticipantId;
      if (!toParticipantId) {
        socket.emit('error', { code: 'VALIDATION_ERROR', message: 'toParticipantId is required' });
        return;
      }

      const room = getRoom(ctx.roomId);
      if (!room || !room.participants.has(toParticipantId)) {
        socket.emit('error', { code: 'PARTICIPANT_NOT_FOUND', message: 'Recipient not in room' });
        return;
      }

      const recipient = room.participants.get(toParticipantId);
      if (!recipient?.socketId) return;

      io.to(recipient.socketId).emit(event, {
        fromParticipantId: ctx.participantId,
        sdp: payload.sdp,
        candidate: payload.candidate,
      });
    });
  }
}

module.exports = { registerWebRtcHandlers };
