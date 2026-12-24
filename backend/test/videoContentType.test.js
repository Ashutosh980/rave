const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Point storage at a temp folder before the app reads its config.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rave-video-'));
process.env.VIDEO_STORAGE_DIR = path.join(tmp, 'videos');
process.env.ROOMS_FILE = path.join(tmp, 'rooms.json');
fs.mkdirSync(process.env.VIDEO_STORAGE_DIR, { recursive: true });

const { createApp } = require('../src/app');
const { createRoom, setRoomVideo } = require('../src/services/roomService');
const { getVideoContentType } = require('../src/services/videoService');

describe('video content type', () => {
  it('maps every accepted format, case-insensitively', () => {
    assert.equal(getVideoContentType('A.mp4'), 'video/mp4');
    assert.equal(getVideoContentType('A.webm'), 'video/webm');
    assert.equal(getVideoContentType('A.MKV'), 'video/x-matroska');
    assert.equal(getVideoContentType('A.mov'), 'video/quicktime');
    assert.equal(getVideoContentType('A.avi'), 'video/x-msvideo');
    assert.equal(getVideoContentType('A.xyz'), 'application/octet-stream');
  });

  describe('GET /api/videos/:roomId', () => {
    let server;
    let base;
    before(async () => {
      server = createApp().listen(0);
      await new Promise((r) => server.once('listening', r));
      base = `http://127.0.0.1:${server.address().port}`;
    });
    after(() => {
      server.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    });

    function roomWithVideo(ext) {
      const { room } = createRoom('Host');
      const name = `${room.id}${ext}`;
      fs.writeFileSync(path.join(process.env.VIDEO_STORAGE_DIR, name), Buffer.alloc(1000, 1));
      setRoomVideo(room.id, name);
      return room.id;
    }

    it('serves a full .webm file as video/webm', async () => {
      const res = await fetch(`${base}/api/videos/${roomWithVideo('.webm')}`);
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('content-type'), 'video/webm');
      await res.arrayBuffer();
    });

    it('serves a range of a .mkv file as video/x-matroska', async () => {
      const res = await fetch(`${base}/api/videos/${roomWithVideo('.mkv')}`, {
        headers: { Range: 'bytes=0-99' },
      });
      assert.equal(res.status, 206);
      assert.equal(res.headers.get('content-type'), 'video/x-matroska');
      assert.equal((await res.arrayBuffer()).byteLength, 100);
    });

    it('still serves .mp4 as video/mp4', async () => {
      const res = await fetch(`${base}/api/videos/${roomWithVideo('.mp4')}`, {
        headers: { Range: 'bytes=0-' },
      });
      assert.equal(res.headers.get('content-type'), 'video/mp4');
      await res.arrayBuffer();
    });
  });
});
