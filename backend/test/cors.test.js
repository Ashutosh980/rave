const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rave-cors-'));
process.env.VIDEO_STORAGE_DIR = path.join(tmp, 'videos');
process.env.ROOMS_FILE = path.join(tmp, 'rooms.json');
process.env.CORS_ORIGINS = 'https://allowed.example, https://trailing.example/';

const { createApp } = require('../src/app');
const { initSockets } = require('../src/sockets');
const { isOriginAllowed } = require('../src/utils/origins');

describe('isOriginAllowed', () => {
  it('allows requests with no Origin (native apps, curl)', () => {
    assert.equal(isOriginAllowed(undefined, []), true);
  });
  it('refuses any browser origin by default', () => {
    assert.equal(isOriginAllowed('https://evil.example', []), false);
  });
  it('allows listed origins only', () => {
    assert.equal(isOriginAllowed('https://a.example', ['https://a.example']), true);
    assert.equal(isOriginAllowed('https://b.example', ['https://a.example']), false);
  });
  it('allows everything with "*"', () => {
    assert.equal(isOriginAllowed('https://any.example', ['*']), true);
  });
  it('ignores a trailing slash in CORS_ORIGINS', () => {
    assert.equal(isOriginAllowed('https://trailing.example'), true);
  });
});

describe('HTTP and Socket.IO origin checks', () => {
  let server;
  let base;
  before(async () => {
    server = http.createServer(createApp());
    initSockets(server);
    server.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const health = (origin) => fetch(`${base}/health`, { headers: origin ? { Origin: origin } : {} });

  it('serves requests with no Origin, without CORS headers', async () => {
    const res = await health();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    await res.json();
  });

  it('serves an allowed origin with a matching CORS header', async () => {
    const res = await health('https://allowed.example');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://allowed.example');
    await res.json();
  });

  it('refuses another site with 403, before any handler runs', async () => {
    const res = await fetch(`${base}/api/rooms`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'u' }),
    });
    assert.equal(res.status, 403);
    assert.equal(res.headers.get('access-control-allow-origin'), null);
    assert.equal((await res.json()).error, 'ORIGIN_NOT_ALLOWED');
  });

  /** Raw WebSocket upgrade to Socket.IO; resolves with the HTTP status line. */
  function handshake(origin) {
    return new Promise((resolve, reject) => {
      const req = http.request(`${base}/socket.io/?EIO=4&transport=websocket`, {
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': 'dGhlIHNhbXBsZSBub25jZQ==',
          ...(origin ? { Origin: origin } : {}),
        },
      });
      req.on('upgrade', (res, socket) => { socket.destroy(); resolve(res.statusCode); });
      req.on('response', (res) => { res.resume(); resolve(res.statusCode); });
      req.on('error', reject);
      req.end();
    });
  }

  it('accepts a WebSocket handshake with no Origin (the app)', async () => {
    assert.equal(await handshake(), 101);
  });

  it('accepts a WebSocket handshake from an allowed origin', async () => {
    assert.equal(await handshake('https://allowed.example'), 101);
  });

  it('refuses a WebSocket handshake from another site', async () => {
    assert.notEqual(await handshake('https://evil.example'), 101);
  });
});
