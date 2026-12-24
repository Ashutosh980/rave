const { AccessToken, TrackSource } = require('livekit-server-sdk');
const { LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET } = require('../config');

/**
 * Tokens are checked only when a phone connects to LiveKit; after that
 * LiveKit refreshes the session itself. So a short lifetime is enough and
 * limits the damage if one leaks.
 */
const TOKEN_TTL_SECONDS = 15 * 60;

function readLiveKitConfig() {
  return { url: LIVEKIT_URL, apiKey: LIVEKIT_API_KEY, apiSecret: LIVEKIT_API_SECRET };
}

function isLiveKitConfigured(config = readLiveKitConfig()) {
  return Boolean(config.url && config.apiKey && config.apiSecret);
}

/** One LiveKit room per Rave room. */
function liveKitRoomName(roomId) {
  return `rave-${roomId}`;
}

/**
 * Creates a LiveKit access token for one participant of a Rave room.
 * Only the host may publish video, and only from the camera or a screen
 * share; everyone else can only watch.
 *
 * @returns {Promise<{ url: string, token: string, roomName: string }>}
 */
async function createLiveKitToken(
  { roomId, participantId, username, isHost },
  config = readLiveKitConfig(),
) {
  if (!isLiveKitConfigured(config)) {
    throw new Error('LiveKit is not configured');
  }
  const roomName = liveKitRoomName(roomId);
  const at = new AccessToken(config.apiKey, config.apiSecret, {
    identity: participantId,
    name: username,
    ttl: TOKEN_TTL_SECONDS,
  });
  at.addGrant({
    room: roomName,
    roomJoin: true,
    canSubscribe: true,
    canPublish: isHost,
    canPublishSources: isHost ? [TrackSource.CAMERA, TrackSource.SCREEN_SHARE] : [],
    canPublishData: false,
  });
  return { url: config.url, token: await at.toJwt(), roomName };
}

/** Startup log line; never prints the key or secret. */
function describeLiveKitConfig(config = readLiveKitConfig()) {
  return isLiveKitConfigured(config)
    ? `LiveKit: ${config.url}`
    : 'LiveKit: not configured (set LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET); live streaming disabled';
}

module.exports = {
  createLiveKitToken,
  isLiveKitConfigured,
  liveKitRoomName,
  describeLiveKitConfig,
  TOKEN_TTL_SECONDS,
};
