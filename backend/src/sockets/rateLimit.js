const { createRateLimiter } = require('../utils/rateLimiter');

/**
 * Per-socket limits for each client event: [capacity, refill per second].
 * Capacity is the burst allowed; the refill is the sustained rate.
 */
const SOCKET_EVENT_LIMITS = {
  join_room: [5, 0.5],
  leave_room: [5, 0.5],
  chat_message: [5, 1],
  sync_play: [20, 5],
  sync_pause: [20, 5],
  sync_seek: [20, 5], // scrubbing sends seeks in bursts
  sync_rate: [20, 5],
  video_ready: [5, 0.5],
  time_sync: [10, 1],
  get_ice_servers: [10, 1],
  live_stream_start: [5, 0.2],
  live_stream_stop: [5, 0.2],
  webrtc_offer: [20, 2],
  webrtc_answer: [20, 2],
  webrtc_ice_candidate: [100, 20], // candidates arrive in bursts
};

/** Events not listed above share this limit. */
const DEFAULT_LIMIT = [20, 2];

const limiters = new Map(
  Object.entries(SOCKET_EVENT_LIMITS).map(([event, [capacity, refillPerSecond]]) => [
    event,
    createRateLimiter({ capacity, refillPerSecond }),
  ]),
);
const defaultLimiter = createRateLimiter({
  capacity: DEFAULT_LIMIT[0],
  refillPerSecond: DEFAULT_LIMIT[1],
});

function limiterFor(event) {
  return limiters.get(event) || defaultLimiter;
}

/**
 * Socket.IO packet middleware. Over the limit, the event is dropped: the
 * client gets an `error` event with code RATE_LIMITED, and an
 * acknowledgement callback, if any, is answered with { ok: false }.
 */
function applySocketRateLimit(socket) {
  socket.use((packet, next) => {
    const [event] = packet;
    const { allowed, retryAfterSeconds } = limiterFor(event).take(`${socket.id}:${event}`);
    if (allowed) return next();

    const err = {
      code: 'RATE_LIMITED',
      message: 'Too many requests, slow down',
      event,
      retryAfterSeconds,
    };
    const ack = packet[packet.length - 1];
    if (typeof ack === 'function') ack({ ok: false, ...err });
    socket.emit('error', err);
    return undefined; // not calling next() drops the event
  });

  socket.on('disconnect', () => {
    for (const event of Object.keys(SOCKET_EVENT_LIMITS)) {
      limiters.get(event).remove(`${socket.id}:${event}`);
    }
    // The default limiter is keyed by event too; pruning clears it.
  });
}

function pruneSocketLimiters() {
  limiters.forEach((l) => l.prune());
  defaultLimiter.prune();
}

module.exports = { applySocketRateLimit, pruneSocketLimiters, SOCKET_EVENT_LIMITS };
