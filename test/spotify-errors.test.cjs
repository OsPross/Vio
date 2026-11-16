'use strict';

const assert = require('node:assert/strict');
const {
  classifyAuthError,
  playerErrorPayload,
  isPremiumRequired,
} = require('../electron/lib/spotify-errors.cjs');

const err = (message, extra = {}) => Object.assign(new Error(message), extra);

// Premium only when Spotify says so.
assert.equal(isPremiumRequired('PREMIUM_REQUIRED', ''), true);
assert.equal(isPremiumRequired('', 'Player command failed: Premium required'), true);
assert.equal(isPremiumRequired('UNKNOWN', 'Player command failed: Restriction violated'), false);

// Player 403 for a Premium user (restriction) must NOT say "not on the Dashboard list".
let p = playerErrorPayload(
  err('Player command failed: Restriction violated', { status: 403, reason: 'UNKNOWN', restricted: true }),
);
assert.equal(p.errorCode, undefined);
assert.equal(p.premium, false);
assert.equal(p.restricted, true);

// Player 403 Premium required → premium flag, no dashboard code.
p = playerErrorPayload(
  err('Player command failed: Premium required', { status: 403, reason: 'PREMIUM_REQUIRED', premium: true }),
);
assert.equal(p.premium, true);
assert.equal(p.errorCode, undefined);

// NO_ACTIVE_DEVICE stays a device problem.
p = playerErrorPayload(err('Player command failed: No active device found', { status: 404, reason: 'NO_ACTIVE_DEVICE', noDevice: true }));
assert.equal(p.noDevice, true);
assert.equal(p.errorCode, undefined);

// Development-mode allowlist text → dashboard_user, from player or login.
p = playerErrorPayload(err('User not registered in the Developer Dashboard', { status: 403 }));
assert.equal(p.errorCode, 'dashboard_user');
assert.equal(classifyAuthError(err('Forbidden'), { status: 403 }).code, 'dashboard_user');

// Login failure modes.
assert.equal(classifyAuthError(err('listen EADDRINUSE: address already in use')).code, 'port_busy');
assert.equal(classifyAuthError(err('Login timed out')).code, 'timeout');
assert.equal(classifyAuthError(err('getaddrinfo ENOTFOUND accounts.spotify.com')).code, 'network');
assert.equal(classifyAuthError(err('INVALID_CLIENT: Invalid redirect URI')).code, 'redirect');
assert.equal(classifyAuthError(err('access_denied')).code, 'denied');

console.log('spotify-errors.test.cjs OK');
