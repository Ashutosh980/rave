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
/** LiveKit (live streaming media server). All three are needed to stream. */
const LIVEKIT_URL = process.env.LIVEKIT_URL || '';
const LIVEKIT_API_KEY = process.env.LIVEKIT_API_KEY || '';
const LIVEKIT_API_SECRET = process.env.LIVEKIT_API_SECRET || '';
const MAX_VIDEO_SIZE_MB = parseInt(process.env.MAX_VIDEO_SIZE_MB || '2048', 10);
const MAX_CHAT_MESSAGES = 100;
const MAX_CHAT_MESSAGE_LENGTH = 500;
const MAX_USERNAME_LENGTH = 32;
/**
 * Express `trust proxy` setting, so req.ip is the real client behind a
 * reverse proxy. Railway has one proxy hop: set TRUST_PROXY=1 there.
 * Unset (false) locally, so clients can't spoof X-Forwarded-For.
 */
function parseTrustProxy(value) {
  if (value === undefined || value === '' || value === 'false') return false;
  if (value === 'true') return true;
  const hops = Number(value);
  return Number.isInteger(hops) ? hops : value;
}
const TRUST_PROXY = parseTrustProxy(process.env.TRUST_PROXY);
/**
 * Web origins allowed to call the API from a browser, comma-separated
 * (e.g. "https://rave.example.com"). Empty by default: the mobile app
 * doesn't need CORS. "*" allows every site; avoid it in production.
 */
const CORS_ORIGINS = (process.env.CORS_ORIGINS || '')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);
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
  MAX_CHAT_MESSAGE_LENGTH,
  MAX_USERNAME_LENGTH,
  TRUST_PROXY,
  CORS_ORIGINS,
  LIVEKIT_URL,
  LIVEKIT_API_KEY,
  LIVEKIT_API_SECRET,
  DRIFT_THRESHOLD_MS,
  ROOM_IDLE_TTL_MINUTES,
  ROOM_CLEANUP_INTERVAL_MINUTES,
};
