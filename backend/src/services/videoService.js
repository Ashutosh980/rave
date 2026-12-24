const fs = require('fs');
const path = require('path');
const { VIDEO_STORAGE_DIR } = require('../config');
const { getRoom, setRoomVideo } = require('./roomService');

/**
 * Content types for the formats the upload filter accepts. Players use this
 * header to pick a demuxer, so a wrong value can stop playback outright.
 */
const VIDEO_CONTENT_TYPES = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mov': 'video/quicktime',
  '.avi': 'video/x-msvideo',
};

/** @param {string} filename */
function getVideoContentType(filename) {
  return VIDEO_CONTENT_TYPES[path.extname(filename).toLowerCase()]
    || 'application/octet-stream';
}

function ensureStorageDir() {
  if (!fs.existsSync(VIDEO_STORAGE_DIR)) {
    fs.mkdirSync(VIDEO_STORAGE_DIR, { recursive: true });
  }
}

/**
 * Saves uploaded file for a room. Filename: {roomId}{originalExt}
 * @param {string} roomId
 * @param {Express.Multer.File} file
 */
function saveVideo(roomId, file) {
  const ext = path.extname(file.originalname) || '.mp4';
  const filename = `${roomId}${ext}`;
  const destPath = path.join(VIDEO_STORAGE_DIR, filename);

  fs.renameSync(file.path, destPath);
  setRoomVideo(roomId, filename);

  const stats = fs.statSync(destPath);
  return { filename, size: stats.size, path: destPath };
}

/** @param {string} roomId */
function getVideoPath(roomId) {
  const room = getRoom(roomId);
  if (!room || !room.videoFilename) return null;

  const filePath = path.join(VIDEO_STORAGE_DIR, room.videoFilename);
  if (!fs.existsSync(filePath)) return null;

  return filePath;
}

/** @param {string} roomId */
function getVideoStats(roomId) {
  const filePath = getVideoPath(roomId);
  if (!filePath) return null;
  return fs.statSync(filePath);
}

module.exports = {
  ensureStorageDir,
  saveVideo,
  getVideoPath,
  getVideoStats,
  getVideoContentType,
  VIDEO_CONTENT_TYPES,
};
