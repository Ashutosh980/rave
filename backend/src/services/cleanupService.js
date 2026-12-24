const fs = require('fs');
const path = require('path');
const {
  VIDEO_STORAGE_DIR,
  ROOM_IDLE_TTL_MINUTES,
  ROOM_CLEANUP_INTERVAL_MINUTES,
} = require('../config');
const { rooms, deleteIdleRooms } = require('./roomService');

// Room videos are saved as {roomId}{ext}, with 8-character uppercase room IDs.
// Multer's in-progress uploads use 32-char lowercase hex names with no
// extension, so this pattern never matches (and never deletes) them.
const ROOM_VIDEO_FILE = /^([A-Z0-9]{8})\.[A-Za-z0-9]+$/;

/**
 * Deletes video files that no live room points to: videos of deleted rooms,
 * and a room's previous video when a new upload used a different extension.
 * @returns {string[]} names of the deleted files
 */
function deleteOrphanVideos(storageDir = VIDEO_STORAGE_DIR) {
  let names;
  try {
    names = fs.readdirSync(storageDir);
  } catch {
    return [];
  }

  const deleted = [];
  for (const name of names) {
    const match = ROOM_VIDEO_FILE.exec(name);
    if (!match) continue;

    const room = rooms.get(match[1]);
    if (room && room.videoFilename === name) continue;

    try {
      fs.unlinkSync(path.join(storageDir, name));
      deleted.push(name);
    } catch (err) {
      console.error(`Failed to delete orphan video ${name}:`, err.message);
    }
  }
  return deleted;
}

/** One cleanup pass: idle rooms first, then any videos left without a room. */
function sweep({ ttlMs = ROOM_IDLE_TTL_MINUTES * 60_000, now = Date.now(), storageDir } = {}) {
  const deletedRooms = deleteIdleRooms(ttlMs, now);
  const deletedVideos = deleteOrphanVideos(storageDir);
  if (deletedRooms.length || deletedVideos.length) {
    console.log(
      `Cleanup: deleted ${deletedRooms.length} idle room(s), ${deletedVideos.length} video file(s)`,
    );
  }
  return { deletedRooms, deletedVideos };
}

/** Runs a sweep now and then every ROOM_CLEANUP_INTERVAL_MINUTES. */
function startRoomCleanup() {
  sweep();
  const timer = setInterval(sweep, ROOM_CLEANUP_INTERVAL_MINUTES * 60_000);
  timer.unref(); // don't keep the process alive just for cleanup
  return timer;
}

module.exports = { sweep, deleteOrphanVideos, startRoomCleanup };
