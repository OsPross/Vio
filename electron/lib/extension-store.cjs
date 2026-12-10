'use strict';

/**
 * Pure helpers for Chrome Web Store installs / updates (no Electron; see
 * test/extension-store.test.cjs).
 */
const { isChromeExtensionId } = require('./chrome-extension-id.cjs');

/** Chrome Web Store id of a record: the cws: source first, then a Chrome-style id. */
function storeIdOf(rec) {
  const fromSource =
    typeof rec?.source === 'string' ? /^cws:([a-p]{32})$/i.exec(rec.source)?.[1] : null;
  if (fromSource) return fromSource.toLowerCase();
  if (rec?.chromeId && isChromeExtensionId(rec.chromeId)) return rec.chromeId;
  if (rec && isChromeExtensionId(rec.id)) return rec.id;
  return null;
}

/** -1 / 0 / 1 for dotted versions (Chrome extension versions are 1–4 integers). */
function compareVersions(a, b) {
  const pa = String(a || '0').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b || '0').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * Newer version from Google's update2 XML (response=updatecheck), or null.
 * @param {string} xml
 * @param {string} current
 */
function newerVersionFromUpdateXml(xml, current) {
  const text = String(xml || '');
  if (/status="noupdate"/i.test(text)) return null;
  const m = /<updatecheck[^>]*\bversion="([^"]+)"/i.exec(text);
  if (!m) return null;
  return compareVersions(m[1], current) > 0 ? m[1] : null;
}

/**
 * One plain sentence for an install / update failure (UI shows it as is).
 * @param {unknown} err
 */
function friendlyInstallError(err) {
  const raw = String((err && err.message) || err || '');
  const s = raw.toLowerCase();
  if (/enotfound|econnrefused|econnreset|etimedout|err_internet_disconnected|err_name_not_resolved|err_network|err_connection|fetch failed|network/i.test(s)) {
    return 'Brak połączenia z Chrome Web Store. Sprawdź internet i spróbuj ponownie.';
  }
  if (/404|unknownapplication|niedostępne w sklepie|nieprawidłowe id|podaj id/i.test(s)) {
    return 'Nie znaleziono tego rozszerzenia w Chrome Web Store.';
  }
  if (/manifest|cr24|crx|zip|archive|expand-archive|magic|nie jest plikiem|pusty|json|unexpected token/i.test(s)) {
    return 'To nie jest poprawna paczka rozszerzenia Chrome.';
  }
  if (/manifest_version|not supported|unsupported|nieobsługiwan/i.test(s)) {
    return 'Ta wersja rozszerzenia nie jest obsługiwana w Vio.';
  }
  if (/klucza crx|id rozszerzenia .* ≠/i.test(s)) {
    return 'Paczka nie pasuje do rozszerzenia ze sklepu. Usuń je i zainstaluj ponownie.';
  }
  return 'Nie udało się zainstalować rozszerzenia. Spróbuj ponownie.';
}

module.exports = {
  storeIdOf,
  compareVersions,
  newerVersionFromUpdateXml,
  friendlyInstallError,
};
