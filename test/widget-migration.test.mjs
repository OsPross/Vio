/**
 * Removed widget types (Spotify) disappear from a saved layout; the rest keep position.
 */
import assert from 'node:assert/strict';
import { normalizeHomeWidgets } from '../src/store/homeSlice.ts';

const saved = [
  { id: 'w-sp', type: 'spotify', size: 'M', anchor: 'left', x: 0, y: 40, settings: { clientId: 'x' } },
  { id: 'w-we', type: 'weather', size: 'M', anchor: 'left', x: 0, y: 64, settings: {} },
  { id: 'w-no', type: 'notes', size: 'L', anchor: 'right', x: -10, y: 40, settings: {} },
];
const out = normalizeHomeWidgets(saved);
assert.deepEqual(out.map((w) => w.type), ['weather', 'notes']);
const weather = out.find((w) => w.id === 'w-we');
assert.equal(weather.anchor, 'left');
assert.equal(weather.y, 64);
console.log('widget-migration.test.mjs: ok');
