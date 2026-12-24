const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const {
  readIceConfig,
  getIceServers,
  mintSharedSecretCredentials,
  describeIceConfig,
} = require('../src/services/iceService');

describe('iceService', () => {
  it('defaults to Google STUN and no TURN', () => {
    const { iceServers, ttlSeconds } = getIceServers('p1', readIceConfig({}));
    assert.deepEqual(iceServers, [{ urls: ['stun:stun.l.google.com:19302'] }]);
    assert.equal(ttlSeconds, null);
  });

  it('allows turning STUN off with an empty STUN_URLS', () => {
    assert.deepEqual(getIceServers('p1', readIceConfig({ STUN_URLS: '' })).iceServers, []);
  });

  it('adds TURN with static credentials', () => {
    const config = readIceConfig({
      TURN_URLS: 'turn:turn.example.com:3478, turns:turn.example.com:5349',
      TURN_USERNAME: 'user',
      TURN_CREDENTIAL: 'pass',
    });
    const turn = getIceServers('p1', config).iceServers[1];
    assert.deepEqual(turn, {
      urls: ['turn:turn.example.com:3478', 'turns:turn.example.com:5349'],
      username: 'user',
      credential: 'pass',
    });
  });

  it('mints short-lived coturn credentials from a shared secret', () => {
    const now = 1_700_000_000_000;
    const config = readIceConfig({
      TURN_URLS: 'turn:turn.example.com:3478',
      TURN_SECRET: 's3cret',
      TURN_TTL_SECONDS: '600',
    });
    const { iceServers, ttlSeconds } = getIceServers('p1', config, now);
    const turn = iceServers[1];

    assert.equal(ttlSeconds, 600);
    assert.equal(turn.username, `${now / 1000 + 600}:p1`);
    const expected = crypto.createHmac('sha1', 's3cret').update(turn.username).digest('base64');
    assert.equal(turn.credential, expected);
  });

  it('prefers the shared secret when both kinds of credentials are set', () => {
    const config = readIceConfig({
      TURN_URLS: 'turn:t:3478', TURN_SECRET: 'x', TURN_USERNAME: 'u', TURN_CREDENTIAL: 'c',
    });
    assert.notEqual(getIceServers('p1', config).iceServers[1].username, 'u');
  });

  it('leaves TURN out when URLs are set but credentials are missing', () => {
    const config = readIceConfig({ TURN_URLS: 'turn:t:3478', TURN_USERNAME: 'u' });
    assert.equal(getIceServers('p1', config).iceServers.length, 1);
    assert.match(describeIceConfig(config), /TURN disabled/);
  });

  it('never prints secrets in the startup log line', () => {
    const config = readIceConfig({ TURN_URLS: 'turn:t:3478', TURN_SECRET: 'topsecret' });
    assert.ok(!describeIceConfig(config).includes('topsecret'));
  });

  it('gives each user different credentials', () => {
    const a = mintSharedSecretCredentials('s', 'alice', 60, 0);
    const b = mintSharedSecretCredentials('s', 'bob', 60, 0);
    assert.notEqual(a.credential, b.credential);
  });
});
