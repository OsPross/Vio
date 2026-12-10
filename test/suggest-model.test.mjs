import assert from 'node:assert/strict';
import { buildSuggestRows, normalizeSuggestUrl, splitMatch } from '../src/features/suggest/suggestModel.ts';

const items = [
  { kind: 'history', title: 'Vio docs', url: 'https://vio.example/docs', score: 5 },
  { kind: 'query', title: 'vio browser' },
  { kind: 'tab', title: 'Vio', url: 'https://vio.example/', tabId: 't1', score: 3 },
  { kind: 'bookmark', title: 'Vio blog', url: 'https://blog.vio.example/', score: 9 },
  { kind: 'history', title: 'dup', url: 'https://blog.vio.example' },
  { kind: 'history', title: 'about', url: 'about:blank' },
];
const remote = [{ kind: 'remote', title: 'vio review', fill: 'vio review' }];

// Best match first (highest score), then tabs, bookmarks, history, search; deduped; skips.
let rows = buildSuggestRows({ items, remote, max: 8, skip: (u) => u.startsWith('about:') });
assert.deepEqual(
  rows.map((r) => `${r.section}:${r.item.title}`),
  ['top:Vio blog', 'tabs:Vio', 'history:Vio docs', 'search:vio browser', 'search:vio review'],
);
assert.deepEqual(rows.map((r) => r.divider), [false, true, true, true, false]);

// Completion row is the best match and suppresses its own duplicate.
rows = buildSuggestRows({
  best: { kind: 'completion', title: 'vio.example', url: 'https://vio.example/' },
  items,
  remote,
  max: 3,
});
assert.equal(rows[0].item.kind, 'completion');
assert.equal(rows.length, 3);
assert.ok(!rows.some((r, i) => i > 0 && r.item.url === 'https://vio.example/'));

// Highlight: first case-insensitive occurrence.
assert.deepEqual(splitMatch('Hello Vio world', 'vio'), [
  { text: 'Hello ', match: false },
  { text: 'Vio', match: true },
  { text: ' world', match: false },
]);
assert.deepEqual(splitMatch('abc', ''), [{ text: 'abc', match: false }]);
assert.deepEqual(splitMatch('abc', 'zz'), [{ text: 'abc', match: false }]);

// Dedup by normalized URL: no #fragment, trailing slash or utm_* params.
assert.equal(
  normalizeSuggestUrl('https://Example.com/a/?utm_source=x&id=2#top'),
  normalizeSuggestUrl('https://example.com/a?id=2'),
);
{
  const rows = buildSuggestRows({
    items: [
      { kind: 'history', title: 'A', url: 'https://ex.com/page/', score: 2 },
      { kind: 'history', title: 'A again', url: 'https://ex.com/page#x' },
      { kind: 'bookmark', title: 'A tracked', url: 'https://ex.com/page?utm_medium=y' },
    ],
    remote: [],
    max: 8,
  });
  assert.equal(rows.length, 1, 'same page shows once');
}

console.log('suggest-model.test.mjs: ok');
