const { CORS_ORIGINS } = require('../config');

/**
 * Decides whether a request's Origin may use the API.
 *
 * - No Origin header: allowed. Native apps (the Flutter app on Android and
 *   iOS), curl and server-to-server calls don't send one, and CORS is a
 *   browser-only concern.
 * - Origin listed in CORS_ORIGINS, or CORS_ORIGINS is "*": allowed.
 * - Any other Origin (a web page on another site): refused.
 *
 * @param {string|undefined} origin
 * @param {string[]} [allowed]
 */
function isOriginAllowed(origin, allowed = CORS_ORIGINS) {
  if (!origin) return true;
  return allowed.includes('*') || allowed.includes(origin);
}

module.exports = { isOriginAllowed };
