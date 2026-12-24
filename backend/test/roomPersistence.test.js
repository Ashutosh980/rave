const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { loadRoomsFromDisk, createSaver } = require('../src/services/roomPersistence');

function makeRoom(id) {
  return {
    id,
    hostId: 'h1',
    participants: new Map([['h1', { id: 'h1', username: 'Host', socketId: null }]]),
    chatMessages: [],
  };
}

describe('roomPersistence', () => {
  let dir;
  let file;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rave-persist-'));
    file = path.join(dir, 'nested', 'rooms.json');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('round-trips rooms, including the participants map', async () => {
    const rooms = new Map([['ABCD1234', makeRoom('ABCD1234')]]);
    const saver = createSaver(rooms, { file, debounceMs: 5 });
    saver.schedule();
    await saver.idle();

    const loaded = loadRoomsFromDisk(file);
    assert.equal(loaded.size, 1);
    assert.ok(loaded.get('ABCD1234').participants instanceof Map);
    assert.equal(loaded.get('ABCD1234').participants.get('h1').username, 'Host');
  });

  it('batches many changes into one write', async () => {
    const rooms = new Map();
    const saver = createSaver(rooms, { file, debounceMs: 20 });
    let writes = 0;
    const original = fs.promises.rename;
    fs.promises.rename = async (...args) => { writes += 1; return original(...args); };
    try {
      for (let i = 0; i < 50; i += 1) {
        rooms.set(`ROOM${String(i).padStart(4, '0')}`, makeRoom(`R${i}`));
        saver.schedule();
      }
      await saver.idle();
    } finally {
      fs.promises.rename = original;
    }
    assert.equal(writes, 1);
    assert.equal(loadRoomsFromDisk(file).size, 50);
  });

  it('does not write until the debounce has passed', () => {
    const saver = createSaver(new Map([['A', makeRoom('A')]]), { file, debounceMs: 10_000 });
    saver.schedule();
    assert.equal(fs.existsSync(file), false);
    saver.flushSync();
    assert.equal(fs.existsSync(file), true);
  });

  it('flushSync saves the latest state and cancels the pending write', async () => {
    const rooms = new Map([['A', makeRoom('A')]]);
    const saver = createSaver(rooms, { file, debounceMs: 10_000 });
    saver.schedule();
    rooms.set('B', makeRoom('B'));
    saver.flushSync();
    await saver.idle();
    assert.deepEqual([...loadRoomsFromDisk(file).keys()].sort(), ['A', 'B']);
  });

  it('keeps the previous file intact and leaves no temp file behind', async () => {
    const rooms = new Map([['A', makeRoom('A')]]);
    const saver = createSaver(rooms, { file, debounceMs: 5 });
    saver.flushSync();
    rooms.set('B', makeRoom('B'));
    saver.schedule();
    await saver.idle();
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['rooms.json']);
  });

  it('starts empty instead of crashing on a corrupt file', () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '{"half": ');
    assert.equal(loadRoomsFromDisk(file).size, 0);
  });
});
