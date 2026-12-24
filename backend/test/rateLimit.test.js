const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rave-ratelimit-'));
process.env.VIDEO_STORAGE_DIR = path.join(tmp, 'videos');
process.env.ROOMS_FILE = path.join(tmp, 'rooms.json');

const { createRateLimiter } = require('../src/utils/rateLimiter');
const { applySocketRateLimit } = require('../src/sockets/rateLimit');
const { registerSocketHandlers } = require('../src/sockets/roomHandlers');
const { createApp } = require('../src/app');

describe('createRateLimiter', () => {
  it('allows a burst up to capacity, then refuses', () => {
    let t = 0;
    const limiter = createRateLimiter({ capacity: 3, refillPerSecond: 1, now: () => t });
    assert.deepEqual([1, 2, 3, 4].map(() => limiter.take('a').allowed), [true, true, true, false]);
  });

  it('refills over time and says when to retry', () => {
    let t = 0;
    const limiter = createRateLimiter({ capacity: 1, refillPerSecond: 0.5, now: () => t });
    limiter.take('a');
    assert.deepEqual(limiter.take('a'), { allowed: false, retryAfterSeconds: 2 });
    t = 2000;
    assert.equal(limiter.take('a').allowed, true);
  });

  it('never refills past capacity', () => {
    let t = 0;
    const limiter = createRateLimiter({ capacity: 2, refillPerSecond: 1, now: () => t });
    t = 60_000;
    assert.deepEqual([1, 2, 3].map(() => limiter.take('a').allowed), [true, true, false]);
  });

  it('keeps separate limits per key', () => {
    const limiter = createRateLimiter({ capacity: 1, refillPerSecond: 1 });
    assert.equal(limiter.take('a').allowed, true);
    assert.equal(limiter.take('b').allowed, true);
    assert.equal(limiter.take('a').allowed, false);
  });

  it('prunes fully refilled buckets but keeps busy ones', () => {
    let t = 0;
    const limiter = createRateLimiter({ capacity: 2, refillPerSecond: 1, now: () => t });
    limiter.take('idle');
    limiter.take('busy');
    limiter.take('busy');
    t = 1000; // idle is full again; busy has 1 of 2
    limiter.prune();
    assert.equal(limiter.size(), 1);
  });
});

/** Minimal stand-in for a server-side Socket.IO socket. */
function fakeSocket(id) {
  const handlers = {};
  const middleware = [];
  const emitted = [];
  return {
    id,
    emitted,
    use: (fn) => middleware.push(fn),
    on: (event, fn) => { handlers[event] = fn; },
    emit: (event, payload) => emitted.push([event, payload]),
    join: () => {},
    to: () => ({ emit: () => {} }),
    /** Delivers a client packet through middleware, like Socket.IO does. */
    receive(event, ...args) {
      const packet = [event, ...args];
      let i = 0;
      const next = () => {
        const fn = middleware[i++];
        if (fn) fn(packet, next);
        else handlers[event]?.(...args);
      };
      next();
    },
  };
}

describe('socket rate limit', () => {
  it('drops chat messages past the burst and tells the client', () => {
    const socket = fakeSocket('s-chat');
    applySocketRateLimit(socket);
    let delivered = 0;
    socket.on('chat_message', () => { delivered += 1; });

    for (let i = 0; i < 8; i += 1) socket.receive('chat_message', { content: 'hi' });

    assert.equal(delivered, 5);
    const errors = socket.emitted.filter(([e, p]) => e === 'error' && p.code === 'RATE_LIMITED');
    assert.equal(errors.length, 3);
    assert.equal(errors[0][1].event, 'chat_message');
  });

  it('answers an acknowledgement with ok: false when limited', () => {
    const socket = fakeSocket('s-ack');
    applySocketRateLimit(socket);
    socket.on('get_livekit_token', (_p, ack) => ack({ ok: true }));
    const replies = [];
    for (let i = 0; i < 11; i += 1) socket.receive('get_livekit_token', {}, (r) => replies.push(r));
    assert.equal(replies.filter((r) => r.ok).length, 10);
    assert.equal(replies.at(-1).code, 'RATE_LIMITED');
  });

  it('limits each socket separately', () => {
    const a = fakeSocket('s-a');
    const b = fakeSocket('s-b');
    [a, b].forEach((s) => { applySocketRateLimit(s); s.on('chat_message', () => {}); });
    for (let i = 0; i < 6; i += 1) a.receive('chat_message', {});
    b.receive('chat_message', {});
    assert.equal(b.emitted.length, 0);
  });
});

describe('input validation', () => {
  function joinWith(payload) {
    const socket = fakeSocket(`s-${Math.random()}`);
    registerSocketHandlers({ to: () => ({ emit: () => {} }) }, socket);
    let reply;
    socket.receive('join_room', payload, (r) => { reply = r; });
    return reply;
  }

  it('rejects a non-string roomId or username instead of crashing', () => {
    assert.equal(joinWith({ roomId: 123, username: 'a' }).code, 'VALIDATION_ERROR');
    assert.equal(joinWith({ roomId: 'ABC', username: { x: 1 } }).code, 'VALIDATION_ERROR');
  });

  it('survives leave_room with a non-string roomId', () => {
    const socket = fakeSocket('s-leave');
    registerSocketHandlers({ to: () => ({ emit: () => {} }) }, socket);
    assert.doesNotThrow(() => socket.receive('leave_room', { roomId: 42 }));
  });

  it('rejects a username over 32 characters when joining', () => {
    assert.match(joinWith({ roomId: 'ABC', username: 'x'.repeat(33) }).message, /at most 32/);
  });
});

describe('HTTP rate limits', () => {
  let server;
  let base;
  before(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const createRoom = (username = 'u') => fetch(`${base}/api/rooms`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username }),
  });

  it('rejects a username over 32 characters when creating a room', async () => {
    const res = await createRoom('x'.repeat(33));
    assert.equal(res.status, 400);
    await res.json();
  });

  it('replies 429 with Retry-After after 5 rooms in a row', async () => {
    const statuses = [];
    for (let i = 0; i < 6; i += 1) {
      const res = await createRoom();
      statuses.push(res.status);
      if (res.status === 429) {
        assert.ok(Number(res.headers.get('retry-after')) > 0);
        assert.equal((await res.json()).error, 'RATE_LIMITED');
      } else {
        await res.json();
      }
    }
    // The 33-character request above also used a token: 4 created, then 429s.
    assert.deepEqual(statuses, [201, 201, 201, 201, 429, 429]);
  });

  it('ignores X-Forwarded-For when TRUST_PROXY is not set', async () => {
    const res = await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '9.9.9.9' },
      body: JSON.stringify({ username: 'u' }),
    });
    assert.equal(res.status, 429);
    await res.json();
  });
});
