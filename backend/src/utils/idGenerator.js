const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');

/** Generates a short human-friendly room code (8 chars, uppercase). */
function generateRoomId() {
  return uuidv4().replace(/-/g, '').slice(0, 8).toUpperCase();
}

function generateId() {
  return uuidv4();
}

/** Secret per-participant credential. Never sent to anyone but its owner. */
function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

/** Constant-time string comparison; false if either side is missing. */
function tokensMatch(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

module.exports = { generateRoomId, generateId, generateToken, tokensMatch };
