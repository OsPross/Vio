/**
 * Per-tab session back/forward (about:* ↔ www).
 * Run: npx tsx test/tab-session-history.test.mjs
 */
import assert from 'node:assert/strict';
import {
  dropTabSessionHistory,
  exportTabSessionHistory,
  importTabSessionHistory,
  recordTabSessionUrl,
  tabSessionBack,
  tabSessionBackTo,
  tabSessionCanBack,
  tabSessionCanForward,
  tabSessionForward,
  tabSessionPeekBack,
  tabSessionPeekForward,
} from '../src/lib/tabSessionHistory.ts';

const id = 'tab-1';
dropTabSessionHistory(id);

recordTabSessionUrl(id, 'https://a.example/');
recordTabSessionUrl(id, 'about:history');
assert.equal(tabSessionCanBack(id), true);
assert.equal(tabSessionCanForward(id), false);
assert.equal(tabSessionPeekBack(id), 'https://a.example/');

const back = tabSessionBack(id);
assert.equal(back, 'https://a.example/');
assert.equal(tabSessionCanForward(id), true);
assert.equal(tabSessionPeekForward(id), 'about:history');

const fwd = tabSessionForward(id);
assert.equal(fwd, 'about:history');

recordTabSessionUrl(id, 'https://b.example/');
assert.equal(tabSessionCanForward(id), false);
assert.equal(tabSessionPeekBack(id), 'about:history');
assert.equal(tabSessionBack(id), 'about:history');
assert.equal(tabSessionBack(id), 'https://a.example/');

// Webview-style sync: landing on previous entry decrements index
recordTabSessionUrl(id, 'https://a.example/');
recordTabSessionUrl(id, 'https://c.example/');
recordTabSessionUrl(id, 'https://a.example/'); // mimics goBack
assert.equal(tabSessionCanForward(id), true);
assert.equal(tabSessionPeekForward(id), 'https://c.example/');

dropTabSessionHistory(id);
assert.equal(tabSessionCanBack(id), false);

recordTabSessionUrl(id, 'https://x.example/');
recordTabSessionUrl(id, 'https://y.example/');
const snap = exportTabSessionHistory(id);
assert.ok(snap && snap.stack.length === 2);
dropTabSessionHistory(id);
importTabSessionHistory(id, snap);
assert.equal(tabSessionCanBack(id), true);
assert.equal(tabSessionPeekBack(id), 'https://x.example/');
dropTabSessionHistory(id);

// Redirect hop after an about:* page: x.example (intent) → www.x.example (committed).
// The webview has no entry to go back to; back must land on about:history, not on the
// hop (which would redirect forward again).
const isInternal = (u) => u.startsWith('about:');
const r = 'tab-redirect';
dropTabSessionHistory(r);
recordTabSessionUrl(r, 'about:history');
recordTabSessionUrl(r, 'https://x.example/');
recordTabSessionUrl(r, 'https://www.x.example/', true);
assert.equal(tabSessionBackTo(r, isInternal), 'about:history');
assert.equal(tabSessionCanBack(r), false);
dropTabSessionHistory(r);

// Woken tab (webview recreated, no own history): committed pages are not skipped.
const w = 'tab-woken';
dropTabSessionHistory(w);
recordTabSessionUrl(w, 'about:history');
recordTabSessionUrl(w, 'https://a.example/', true);
recordTabSessionUrl(w, 'https://b.example/', true);
assert.equal(tabSessionBackTo(w, isInternal), 'https://a.example/');
assert.equal(tabSessionBackTo(w, isInternal), 'about:history');
dropTabSessionHistory(w);

console.log('tab-session-history.test.mjs: ok');
