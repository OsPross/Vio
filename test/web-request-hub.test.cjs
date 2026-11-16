'use strict';

const assert = require('node:assert/strict');
const hub = require('../electron/lib/web-request-hub.cjs');

/** Fake Electron session: one listener slot per event, like the real webRequest. */
function fakeSession() {
  const slots = {};
  const webRequest = {
    onHeadersReceived(a, b) {
      slots.headers = typeof a === 'function' || a === null ? a : b;
    },
    onCompleted(a, b) {
      slots.completed = typeof a === 'function' || a === null ? a : b;
    },
    onBeforeSendHeaders(a, b) {
      slots.beforeSend = typeof a === 'function' || a === null ? a : b;
    },
  };
  return { slots, webRequest, partition: 'persist:test', ping() { return this.partition; } };
}

function fire(ses, details) {
  return new Promise((resolve) => ses.slots.headers(details, resolve));
}

(async () => {
  const ses = fakeSession();
  const privacy = hub.sessionFacade(ses, 'privacy');
  const ghostery = hub.sessionFacade(ses, 'ghostery');

  // Facade identity is stable per (session, key) — Ghostery keys contexts by session.
  assert.equal(hub.sessionFacade(ses, 'ghostery'), ghostery);
  // Non-webRequest members pass through, bound to the real session.
  assert.equal(ghostery.ping(), 'persist:test');

  // privacy strips Set-Cookie on third-party responses
  privacy.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
    const h = { ...d.responseHeaders };
    delete h['set-cookie'];
    cb({ responseHeaders: h });
  });
  // Ghostery registers later (used to replace privacy) and adds a CSP header
  ghostery.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (d, cb) => {
    cb({ responseHeaders: { ...d.responseHeaders, 'content-security-policy': ['x'] } });
  });

  let out = await fire(ses, {
    url: 'https://tracker.example/p',
    responseHeaders: { 'set-cookie': ['a=1'], 'x-a': ['1'] },
  });
  assert.deepEqual(out.responseHeaders, { 'x-a': ['1'], 'content-security-policy': ['x'] });

  // Ghostery disable() passes null — must only remove Ghostery, not privacy.
  ghostery.webRequest.onHeadersReceived(null);
  out = await fire(ses, { url: 'https://tracker.example/p', responseHeaders: { 'set-cookie': ['a=1'] } });
  assert.deepEqual(out.responseHeaders, {});

  // Filter is honoured (privacy only http/https).
  out = await fire(ses, { url: 'file:///x', responseHeaders: { 'set-cookie': ['a=1'] } });
  assert.deepEqual(out, {});

  // A cancel stops the chain.
  ghostery.webRequest.onHeadersReceived((d, cb) => cb({ cancel: true }));
  out = await fire(ses, { url: 'https://a.example/', responseHeaders: {} });
  assert.deepEqual(out, { cancel: true });

  // onCompleted: metrics and adblock both receive events.
  const seen = [];
  hub.sessionFacade(ses, 'metrics').webRequest.onCompleted((d) => seen.push(`m:${d.url}`));
  hub.onCompleted(ses, 'adblock', { urls: ['https://*/*'] }, (d) => seen.push(`a:${d.url}`));
  ses.slots.completed({ url: 'https://a.example/' });
  ses.slots.completed({ url: 'http://b.example/' });
  assert.deepEqual(seen, ['m:https://a.example/', 'a:https://a.example/', 'm:http://b.example/']);

  // Other webRequest events still go straight to the real session.
  const fn = () => {};
  privacy.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, fn);
  assert.equal(ses.slots.beforeSend, fn);

  // A throwing listener does not break the chain.
  const ses2 = fakeSession();
  hub.onHeadersReceived(ses2, 'bad', () => {
    throw new Error('boom');
  });
  hub.onHeadersReceived(ses2, 'good', (d, cb) => cb({ responseHeaders: { ok: ['1'] } }));
  const origWarn = console.warn;
  console.warn = () => {};
  out = await fire(ses2, { url: 'https://a.example/', responseHeaders: {} });
  console.warn = origWarn;
  assert.deepEqual(out.responseHeaders, { ok: ['1'] });

  console.log('web-request-hub.test.cjs OK');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
