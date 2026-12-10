'use strict';

const assert = require('node:assert/strict');
const {
  storeIdOf,
  compareVersions,
  newerVersionFromUpdateXml,
  friendlyInstallError,
} = require('../electron/lib/extension-store.cjs');

const CWS = 'cmeakgjggjdlcpncigglobpjbkabhmjl';
const DEV = 'lfoeajgcchlidpicbabpmckkejpckcfb';

// The cws: source wins over an id derived from a developer key.
assert.equal(storeIdOf({ id: DEV, chromeId: DEV, source: `cws:${CWS}` }), CWS);
assert.equal(storeIdOf({ id: DEV, chromeId: DEV, source: 'crx' }), DEV);
assert.equal(storeIdOf({ id: 'ext-123', source: 'folder' }), null);

assert.equal(compareVersions('1.10.0', '1.9.9'), 1);
assert.equal(compareVersions('2.0', '2.0.0.0'), 0);
assert.equal(compareVersions('4.9.1', '4.9.135'), -1);

const xml = (v, status = 'ok') =>
  `<?xml version="1.0"?><gupdate><app appid="x"><updatecheck codebase="https://x/y.crx" version="${v}" status="${status}"/></app></gupdate>`;
assert.equal(newerVersionFromUpdateXml(xml('4.9.136'), '4.9.135'), '4.9.136');
assert.equal(newerVersionFromUpdateXml(xml('4.9.135'), '4.9.135'), null);
assert.equal(newerVersionFromUpdateXml('<updatecheck status="noupdate"/>', '1.0'), null);
assert.equal(newerVersionFromUpdateXml('garbage', '1.0'), null);

assert.match(friendlyInstallError(new Error('net::ERR_INTERNET_DISCONNECTED')), /połączenia/);
assert.match(friendlyInstallError(new Error('Rozszerzenie niedostępne w sklepie (HTTP 404) — sprawdź ID')), /Nie znaleziono/);
assert.match(friendlyInstallError(new Error('Brak manifest.json w katalogu / archiwum')), /poprawna paczka/);
assert.match(friendlyInstallError(new Error('Odpowiedź nie jest plikiem CRX (magic="<htm")')), /poprawna paczka/);
assert.match(friendlyInstallError(new Error('???')), /Nie udało się/);

console.log('extension-store.test.cjs OK');
