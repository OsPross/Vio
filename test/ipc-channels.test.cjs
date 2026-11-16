'use strict';

/**
 * A new IPC channel must land in 4 places (CLAUDE.md). The renderer mirror
 * src/lib/ipc-channels.ts is not imported anywhere, so nothing kept it in sync:
 * this test does — channels.cjs ↔ ipc-channels.ts, and every channel preload.cjs uses.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const cjs = require('../electron/ipc/channels.cjs');
const tsSrc = fs.readFileSync(path.join(root, 'src/lib/ipc-channels.ts'), 'utf8');
const preload = fs.readFileSync(path.join(root, 'electron/preload.cjs'), 'utf8');

const tsPairs = Object.fromEntries(
  [...tsSrc.matchAll(/^\s*([A-Z0-9_]+):\s*'([^']+)'/gm)].map((m) => [m[1], m[2]]),
);
assert.deepEqual(tsPairs, { ...cjs }, 'src/lib/ipc-channels.ts must mirror electron/ipc/channels.cjs');

const known = new Set(Object.values(cjs));
const used = [...preload.matchAll(/'(shell:[^']+)'/g)].map((m) => m[1]);
const missing = [...new Set(used)].filter((ch) => !known.has(ch));
assert.deepEqual(missing, [], 'preload.cjs uses channels missing from channels.cjs');

console.log(`ipc-channels.test.cjs OK (${known.size} channels)`);
