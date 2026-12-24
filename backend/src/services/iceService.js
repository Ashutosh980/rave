const crypto = require('crypto');

/** Splits a comma-separated env value into a list, ignoring blanks. */
function parseList(value) {
  return (value || '').split(',').map((s) => s.trim()).filter(Boolean);
}

/**
 * Reads TURN/STUN settings from the environment.
 *
 * TURN credentials can be either:
 *  - static: TURN_USERNAME + TURN_CREDENTIAL (most managed providers), or
 *  - shared secret: TURN_SECRET (coturn `use-auth-secret`), which lets the
 *    backend mint short-lived credentials so no long-lived password ever
 *    reaches a phone.
 */
function readIceConfig(env = process.env) {
  return {
    stunUrls: env.STUN_URLS !== undefined
      ? parseList(env.STUN_URLS)
      : ['stun:stun.l.google.com:19302'],
    turnUrls: parseList(env.TURN_URLS),
    turnUsername: env.TURN_USERNAME || null,
    turnCredential: env.TURN_CREDENTIAL || null,
    turnSecret: env.TURN_SECRET || null,
    turnTtlSeconds: parseInt(env.TURN_TTL_SECONDS || '3600', 10),
  };
}

/**
 * coturn "TURN REST API" credentials: username is "<expiry>:<userId>",
 * credential is base64(HMAC-SHA1(secret, username)). The TURN server checks
 * the HMAC and rejects the username once the expiry time has passed.
 */
function mintSharedSecretCredentials(secret, userId, ttlSeconds, nowMs = Date.now()) {
  const expiry = Math.floor(nowMs / 1000) + ttlSeconds;
  const username = `${expiry}:${userId}`;
  const credential = crypto.createHmac('sha1', secret).update(username).digest('base64');
  return { username, credential };
}

/**
 * ICE servers for one participant, in RTCPeerConnection format.
 * TURN is included only when it is fully configured.
 * @returns {{ iceServers: object[], ttlSeconds: number|null }}
 */
function getIceServers(userId, config = readIceConfig(), nowMs = Date.now()) {
  const iceServers = [];
  if (config.stunUrls.length) iceServers.push({ urls: config.stunUrls });

  let ttlSeconds = null;
  if (config.turnUrls.length) {
    if (config.turnSecret) {
      const creds = mintSharedSecretCredentials(
        config.turnSecret, userId, config.turnTtlSeconds, nowMs,
      );
      iceServers.push({ urls: config.turnUrls, ...creds });
      ttlSeconds = config.turnTtlSeconds;
    } else if (config.turnUsername && config.turnCredential) {
      iceServers.push({
        urls: config.turnUrls,
        username: config.turnUsername,
        credential: config.turnCredential,
      });
    }
  }
  return { iceServers, ttlSeconds };
}

/** Logs at startup whether TURN is set up, without printing any secret. */
function describeIceConfig(config = readIceConfig()) {
  if (!config.turnUrls.length) return 'TURN: not configured (STUN only)';
  if (config.turnSecret) return `TURN: ${config.turnUrls.length} URL(s), shared-secret credentials`;
  if (config.turnUsername && config.turnCredential) {
    return `TURN: ${config.turnUrls.length} URL(s), static credentials`;
  }
  return 'TURN: TURN_URLS set but no credentials (set TURN_SECRET, or TURN_USERNAME and TURN_CREDENTIAL); TURN disabled';
}

module.exports = {
  readIceConfig,
  getIceServers,
  mintSharedSecretCredentials,
  describeIceConfig,
};
