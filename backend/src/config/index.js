const path = require('path');

const PORT = parseInt(process.env.PORT || '3000', 10);
const HOST = process.env.HOST || '0.0.0.0';
const VIDEO_STORAGE_DIR = process.env.VIDEO_STORAGE_DIR
  || path.join(__dirname, '../../storage/videos');
/** Where room state is saved. Must be on the same persistent disk as videos. */
const ROOMS_FILE = process.env.ROOMS_FILE
  || path.join(VIDEO_STORAGE_DIR, '../rooms.json');
/** Room changes within this window are batched into one write. */
const PERSIST_DEBOUNCE_MS = parseInt(process.env.PERSIST_DEBOUNCE_MS || '1000', 10);
const MAX_VIDEO_SIZE_MB = parseInt(process.env.MAX_VIDEO_SIZE_MB || '2048', 10);
const MAX_CHAT_MESSAGES = 100;
const DRIFT_THRESHOLD_MS = 500;
/** Rooms with nobody connected for this long are deleted, with their video. */
const ROOM_IDLE_TTL_MINUTES = parseInt(process.env.ROOM_IDLE_TTL_MINUTES || '60', 10);
const ROOM_CLEANUP_INTERVAL_MINUTES = parseInt(process.env.ROOM_CLEANUP_INTERVAL_MINUTES || '5', 10);

module.exports = {
  PORT,
  HOST,
  VIDEO_STORAGE_DIR,
  ROOMS_FILE,
  PERSIST_DEBOUNCE_MS,
  MAX_VIDEO_SIZE_MB,
  MAX_CHAT_MESSAGES,
  DRIFT_THRESHOLD_MS,
  ROOM_IDLE_TTL_MINUTES,
  ROOM_CLEANUP_INTERVAL_MINUTES,
};
