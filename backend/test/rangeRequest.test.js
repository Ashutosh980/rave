const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rave-range-'));
process.env.VIDEO_STORAGE_DIR = path.join(tmp, 'videos');
process.env.ROOMS_FILE = path.join(tmp, 'rooms.json');
fs.mkdirSync(process.env.VIDEO_STORAGE_DIR, { recursive: true });

const { createApp } = require('../src/app');
const { createRoom, setRoomVideo } = require('../src/services/roomService');
const { parseRangeHeader, pipeFile } = require('../src/utils/rangeRequest');

describe('parseRangeHeader', () => {
  const size = 1000;
  const cases = [
    ['no header', undefined, null],
    ['start and end', 'bytes=0-99', { start: 0, end: 99 }],
    ['open-ended', 'bytes=900-', { start: 900, end: 999 }],
    ['end clamped to file', 'bytes=900-5000', { start: 900, end: 999 }],
    ['suffix: last 100 bytes', 'bytes=-100', { start: 900, end: 999 }],
    ['suffix longer than file', 'bytes=-5000', { start: 0, end: 999 }],
    ['surrounding spaces', ' bytes=0-9 ', { start: 0, end: 9 }],
    ['start past end of file', 'bytes=1000-', { unsatisfiable: true }],
    ['zero-length suffix', 'bytes=-0', { unsatisfiable: true }],
    ['end before start (ignored)', 'bytes=50-10', null],
    ['junk digits (ignored)', 'bytes=10abc-20', null],
    ['other unit (ignored)', 'items=0-5', null],
    ['multiple ranges (ignored)', 'bytes=0-9,20-29', null],
    ['empty range (ignored)', 'bytes=-', null],
  ];
  for (const [name, header, expected] of cases) {
    it(name, () => assert.deepEqual(parseRangeHeader(header, size), expected));
  }

  it('treats any range on an empty file as unsatisfiable', () => {
    assert.deepEqual(parseRangeHeader('bytes=0-', 0), { unsatisfiable: true });
    assert.deepEqual(parseRangeHeader('bytes=-10', 0), { unsatisfiable: true });
  });
});

describe('GET /api/videos/:roomId ranges', () => {
  let server;
  let base;
  let roomId;
  const bytes = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256));

  before(async () => {
    const { room } = createRoom('Host');
    roomId = room.id;
    fs.writeFileSync(path.join(process.env.VIDEO_STORAGE_DIR, `${roomId}.mp4`), bytes);
    setRoomVideo(roomId, `${roomId}.mp4`);
    server = createApp().listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(() => {
    server.closeAllConnections();
    server.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const get = (range) => fetch(`${base}/api/videos/${roomId}`, {
    headers: range ? { Range: range } : {},
  });

  it('serves the last N bytes for a suffix range', async () => {
    const res = await get('bytes=-100');
    assert.equal(res.status, 206);
    assert.equal(res.headers.get('content-range'), 'bytes 900-999/1000');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes.subarray(900));
  });

  it('replies 416 with the real size for a range past the end', async () => {
    const res = await get('bytes=5000-');
    assert.equal(res.status, 416);
    assert.equal(res.headers.get('content-range'), 'bytes */1000');
    await res.arrayBuffer();
  });

  it('sends the whole file for a range it ignores', async () => {
    const res = await get('bytes=0-9,20-29');
    assert.equal(res.status, 200);
    assert.equal((await res.arrayBuffer()).byteLength, 1000);
  });

  it('sends the whole file with no Range header', async () => {
    const res = await get();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('accept-ranges'), 'bytes');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
  });
});

describe('pipeFile', () => {
  it('answers 500 instead of crashing when the file cannot be read', async () => {
    const http = require('http');
    const server = http.createServer((_req, res) => pipeFile(res, '/no/such/file.mp4'));
    server.listen(0);
    await new Promise((r) => server.once('listening', r));
    const original = console.error;
    console.error = () => {};
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/`);
      assert.equal(res.status, 500);
    } finally {
      console.error = original;
      server.closeAllConnections();
      server.close();
    }
  });
});
