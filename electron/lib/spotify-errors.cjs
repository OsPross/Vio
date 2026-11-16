'use strict';

/**
 * Spotify error → stable UI code. Pure (no Electron) so it can be unit-tested.
 * See test/spotify-errors.test.cjs.
 */
const { REDIRECT_PORTS, redirectUriForPort } = require('../spotify-app-config.cjs');

const DASHBOARD_RE = /user not registered|not registered in the developer dashboard|developer dashboard/i;

/** Spotify app in Development mode: account is not on the app's allowlist. */
function isDashboardUserError(message) {
  return DASHBOARD_RE.test(String(message || ''));
}

/** Premium only when Spotify says so — never for every 403. */
function isPremiumRequired(reason, message) {
  return (
    String(reason || '').toUpperCase() === 'PREMIUM_REQUIRED' ||
    /premium required/i.test(String(message || ''))
  );
}

/**
 * Map Spotify / network errors to stable codes for the UI (i18n).
 * @param {unknown} err
 * @param {{ status?: number }} [extra]
 */
function classifyAuthError(err, extra = {}) {
  const status = Number(extra.status || err?.status || 0) || 0;
  const raw = String(err?.message || err || '');
  const lower = raw.toLowerCase();
  if (status === 403 || isDashboardUserError(raw)) {
    return {
      code: 'dashboard_user',
      error:
        'Konto Spotify nie jest na liście aplikacji w Developer Dashboard (tryb Development). Autor Vio musi dodać to konto w panelu Spotify.',
    };
  }
  if (/eaddrinuse|address already in use|port .* zajęty|wszystkie porty/i.test(lower)) {
    return {
      code: 'port_busy',
      error: `Porty lokalne ${REDIRECT_PORTS.join(', ')} są zajęte — zamknij inne aplikacje używające tych portów i spróbuj ponownie.`,
    };
  }
  if (/timeout|timed out/i.test(lower)) {
    return {
      code: 'timeout',
      error: 'Logowanie przekroczyło limit czasu — dokończ zgodę w przeglądarce lub spróbuj ponownie.',
    };
  }
  if (
    /enotfound|econnrefused|econnreset|etimedout|network|fetch failed|getaddrinfo|offline|internet/i.test(
      lower,
    )
  ) {
    return {
      code: 'network',
      error: 'Brak połączenia z internetem lub Spotify jest niedostępne.',
    };
  }
  if (/redirect_uri|invalid redirect|redirect uri/i.test(lower)) {
    return {
      code: 'redirect',
      error: `Redirect URI nie jest zarejestrowany w Spotify Dashboard. Dodaj: ${REDIRECT_PORTS.map(redirectUriForPort).join(', ')}`,
    };
  }
  if (/access_denied|user_cancelled|anulowano/i.test(lower)) {
    return { code: 'denied', error: 'Anulowano logowanie w Spotify.' };
  }
  return { code: 'unknown', error: raw || 'Nie udało się zalogować do Spotify' };
}

/**
 * Player command error payload. A 403 here is usually Premium or a playback restriction;
 * only Spotify's "User not registered in the Developer Dashboard" text means the
 * account is missing from the app allowlist (Development mode).
 */
function playerErrorPayload(err) {
  const status = err.status || 0;
  const classified =
    !err.premium && isDashboardUserError(err.message) ? classifyAuthError(err, { status }) : null;
  return {
    ok: false,
    error: classified ? classified.error : String(err.message || err),
    errorCode: classified ? classified.code : undefined,
    status,
    reason: err.reason || '',
    premium: Boolean(err.premium),
    noDevice: Boolean(err.noDevice),
    needReconnect: Boolean(err.needReconnect),
    restricted: Boolean(err.restricted),
  };
}

module.exports = {
  classifyAuthError,
  playerErrorPayload,
  isPremiumRequired,
  isDashboardUserError,
};
