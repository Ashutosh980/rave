const fs = require('fs');
const path = require('path');
const { ROOMS_FILE, PERSIST_DEBOUNCE_MS } = require('../config');

function serialize(rooms) {
  const out = {};
  for (const [id, room] of rooms) {
    out[id] = { ...room, participants: Array.from(room.participants.entries()) };
  }
  return JSON.stringify(out);
}

function loadRoomsFromDisk(file = ROOMS_FILE) {
  try {
    if (!fs.existsSync(file)) return new Map();

    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const rooms = new Map();
    for (const [id, data] of Object.entries(raw)) {
      rooms.set(id, { ...data, participants: new Map(data.participants) });
    }

    console.log(`Loaded ${rooms.size} room(s) from ${file}`);
    return rooms;
  } catch (err) {
    console.error(`Failed to load rooms from ${file}:`, err.message);
    return new Map();
  }
}

/**
 * Writes the rooms file without ever leaving a half-written file behind:
 * write a temp file next to it, then rename over it (atomic on one disk).
 */
function writeAtomicSync(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

async function writeAtomic(file, data) {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.promises.writeFile(tmp, data);
  await fs.promises.rename(tmp, file);
}

/**
 * Batches saves: many changes within PERSIST_DEBOUNCE_MS become one write,
 * done asynchronously so it never blocks socket handling. Only one write
 * runs at a time; changes made during a write trigger one more write.
 */
function createSaver(rooms, { file = ROOMS_FILE, debounceMs = PERSIST_DEBOUNCE_MS } = {}) {
  let timer = null;
  let writing = null;
  let dirty = false;

  async function run() {
    timer = null;
    if (writing) {
      dirty = true; // write again once the current one finishes
      return;
    }
    dirty = false;
    writing = writeAtomic(file, serialize(rooms))
      .catch((err) => console.error('Failed to save rooms:', err.message))
      .finally(() => {
        writing = null;
        if (dirty) schedule();
      });
    await writing;
  }

  function schedule() {
    if (timer) return;
    timer = setTimeout(run, debounceMs);
    timer.unref(); // pending saves are flushed on shutdown instead
  }

  /** Writes now, synchronously. Use on shutdown so no change is lost. */
  function flushSync() {
    if (timer) clearTimeout(timer);
    timer = null;
    dirty = false;
    try {
      writeAtomicSync(file, serialize(rooms));
    } catch (err) {
      console.error('Failed to save rooms:', err.message);
    }
  }

  /** Resolves once pending and in-progress writes are done (for tests). */
  async function idle() {
    while (timer || writing) {
      if (timer) {
        clearTimeout(timer);
        await run();
      } else {
        await writing;
      }
    }
  }

  return { schedule, flushSync, idle };
}

module.exports = { loadRoomsFromDisk, createSaver };
