'use strict';

const C = require('./channels.cjs');
const popups = require('../popups.cjs');
const contextMenu = require('../context-menu.cjs');

/**
 * Site panel (lock icon): per-tab info, permissions, clear site data.
 * Origin and session always come from the guest itself, never from the renderer.
 * @param {object} deps
 */
function register(deps) {
  const { ipcMain, wrapApp, security, adblock, privacy, guestWebContentsById } = deps;
  const PANEL_PERMISSIONS = ['camera', 'microphone', 'geolocation', 'notifications'];

  function target(event, id) {
    const wc = guestWebContentsById(id);
    if (!wc || wc.isDestroyed() || wc.hostWebContents !== event.sender) return null;
    let url;
    try {
      url = new URL(wc.getURL());
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return { wc, origin: url.origin };
  }

  ipcMain.handle(
    C.PAGE_MENU_RUN,
    wrapApp((event, token, path, offset) =>
      contextMenu.runPageMenuItem(event.sender, token, path, offset),
    ),
  );

  ipcMain.handle(
    C.SITE_INFO,
    wrapApp((event, id) => {
      const t = target(event, id);
      if (!t) return null;
      return {
        origin: t.origin,
        blocked: adblock.getTabBlockedCount(String(t.wc.id)),
        permissions: security.getSitePermissions(t.wc.session, t.origin, PANEL_PERMISSIONS),
        popups: popups.isPopupAllowedForOrigin(t.origin),
      };
    }),
  );

  ipcMain.handle(
    C.SITE_SET_PERMISSION,
    wrapApp((event, id, name, allow) => {
      const t = target(event, id);
      if (!t) return { ok: false };
      if (name === 'popups') {
        if (allow) popups.allowPopupsForOrigin(t.origin);
        else popups.disallowPopupsForOrigin(t.origin);
        return { ok: true };
      }
      // Permissions only exist for HTTPS pages; the handlers deny everything else.
      if (!PANEL_PERMISSIONS.includes(name) || !t.origin.startsWith('https:')) return { ok: false };
      security.setSitePermission(t.wc.session, t.origin, name, Boolean(allow));
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.SITE_CLEAR_DATA,
    wrapApp(async (event, id) => {
      const t = target(event, id);
      if (!t) return { ok: false };
      return privacy.forgetSite(t.wc.session, t.origin);
    }),
  );
}

module.exports = { register };
