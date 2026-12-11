'use strict';

const C = require('./channels.cjs');

/**
 * Window / tab / session / page chrome IPC.
 * @param {object} deps
 */
function register(deps) {
  const {
    ipcMain,
    wrapApp,
    app,
    BrowserWindow,
    nativeTheme,
    dialog,
    createWindow,
    getMainWindow,
    windowMode,
    appSession,
    guestWebContentsById,
    pip,
    certificate,
    suggestedSaveName,
    wvPreloadPath,
  } = deps;

  ipcMain.handle(
    C.NEW_WINDOW,
    wrapApp((_e, opts) => {
      const boot =
        opts && typeof opts === 'object' && typeof opts.boot === 'string' ? opts.boot : undefined;
      const restoreTabs =
        opts && typeof opts === 'object' && Array.isArray(opts.restoreTabs) ? opts.restoreTabs : null;
      createWindow({
        secondary: true,
        boot: boot === 'private' || boot === 'tor' ? boot : undefined,
        restoreTabs,
      });
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.WINDOW_BOOT_GET,
    wrapApp((event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      const meta = windowMode.getWindowMeta(win);
      return {
        mode: meta.mode || 'normal',
        partition: meta.partition || null,
        restoreTabs: meta.restoreTabs || null,
      };
    }),
  );

  ipcMain.handle(
    C.WINDOW_CLOSING_ACK,
    wrapApp((event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win && !win.isDestroyed()) {
        win.__djxxrClosingAck = true;
        win.destroy();
      }
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.QUIT,
    wrapApp(() => {
      app.quit();
      return { ok: true };
    }),
  );

  ipcMain.handle(
    C.WINDOW_TOGGLE_FULLSCREEN,
    wrapApp((event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win || win.isDestroyed()) return { ok: false };
      win.setFullScreen(!win.isFullScreen());
      return { ok: true, fullScreen: win.isFullScreen() };
    }),
  );

  ipcMain.handle(C.SESSION_LOAD, wrapApp(() => appSession.load()));
  ipcMain.handle(C.SESSION_STATUS, wrapApp(() => appSession.getStatus()));
  ipcMain.handle(
    C.SESSION_SAVE,
    wrapApp((_e, snapshot) =>
      appSession.saveSnapshot(snapshot && typeof snapshot === 'object' ? snapshot : {}),
    ),
  );
  ipcMain.handle(C.SESSION_CLEAR, wrapApp(() => appSession.clearSession()));
  ipcMain.handle(C.SESSION_DISMISS_CRASH, wrapApp(() => appSession.dismissCrashOffer()));
  ipcMain.handle(C.SESSION_MARK_CLEAN, wrapApp(() => appSession.markCleanExit()));
  ipcMain.handle(
    C.SESSION_PUSH_CLOSED_WINDOW,
    wrapApp((_e, tabs) => appSession.pushClosedWindow(tabs)),
  );
  ipcMain.handle(C.SESSION_POP_CLOSED_WINDOW, wrapApp(() => appSession.popClosedWindow()));
  ipcMain.handle(
    C.SESSION_NAV_HISTORY,
    wrapApp((_e, webContentsId) => {
      try {
        const { webContents } = require('electron');
        const id = Number(webContentsId);
        if (!Number.isFinite(id)) return null;
        const wc = webContents.fromId(id);
        return appSession.readNavHistory(wc);
      } catch {
        return null;
      }
    }),
  );

  ipcMain.handle(
    C.SET_NATIVE_THEME,
    wrapApp((_e, source) => {
      const src =
        source === 'light' || source === 'dark' || source === 'system' ? source : 'system';
      try {
        nativeTheme.themeSource = src;
        return { ok: true };
      } catch {
        return { ok: false };
      }
    }),
  );

  ipcMain.handle(
    C.SET_TITLEBAR,
    wrapApp((_e, opts) => {
      const mainWindow = getMainWindow();
      if (!mainWindow || mainWindow.isDestroyed()) return { ok: false };
      const color = typeof opts?.color === 'string' ? opts.color : '#12151c';
      const symbolColor = typeof opts?.symbolColor === 'string' ? opts.symbolColor : '#c8cdd6';
      const height = typeof opts?.height === 'number' ? opts.height : 32;
      try {
        mainWindow.setTitleBarOverlay({ color, symbolColor, height });
        mainWindow.setBackgroundColor(color);
        return { ok: true, color, symbolColor, height };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    }),
  );

  ipcMain.handle(
    C.WEBVIEW_PRELOAD,
    wrapApp(() => wvPreloadPath),
  );

  ipcMain.handle(
    C.PICTURE_IN_PICTURE,
    wrapApp(async (_event, webContentsId, opts) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc) return { ok: false, error: 'no-guest' };
      return pip.runPictureInPicture(wc, {
        enterOnly: Boolean(opts && opts.enterOnly),
      });
    }),
  );

  // Tab thumbnails: only guests hosted by the asking window, downscaled, never written to disk.
  /** Tab torn off the strip: clean the payload (never trust the renderer blindly). */
  function cleanDetachedTab(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const url = typeof raw.url === 'string' ? raw.url.trim() : '';
    if (!url || url.length > 8192) return null;
    const out = {
      url,
      title: typeof raw.title === 'string' ? raw.title.slice(0, 500) : url,
      favicon:
        typeof raw.favicon === 'string' && raw.favicon.length < 200000 ? raw.favicon : undefined,
      pinned: false,
    };
    const nh = raw.navHistory;
    if (nh && typeof nh === 'object' && Array.isArray(nh.urlChain)) {
      const urlChain = nh.urlChain
        .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u) && !/\.onion\b/i.test(u))
        .slice(0, 50);
      if (urlChain.length > 1) {
        out.navHistory = {
          urlChain,
          index: Math.min(urlChain.length - 1, Math.max(0, Number(nh.index) || 0)),
        };
      }
    }
    return out;
  }

  /**
   * Back/forward entries can only be restored on a guest that has not loaded anything yet,
   * so arm a one-shot hook for the next webview attached to the target window.
   */
  function armNavRestore(win, tab) {
    const nav = tab.navHistory;
    if (!win || win.isDestroyed() || !nav) return;
    const wc = win.webContents;
    let timer = null;
    const onAttach = (_e, guest) => {
      wc.removeListener('did-attach-webview', onAttach);
      if (timer) clearTimeout(timer);
      try {
        if (/^tor-/i.test(String((guest.session && guest.session.partitionName) || ''))) return;
        // The webview loads the current page itself right after this, so restore only the
        // entries before it (the current page then lands on top; forward entries are dropped).
        const back = nav.urlChain.slice(0, nav.index);
        if (!back.length) return;
        void guest.navigationHistory
          .restore({ index: back.length - 1, entries: back.map((url) => ({ url, title: '' })) })
          .catch(() => {});
      } catch {
        /* history is best effort */
      }
    };
    wc.on('did-attach-webview', onAttach);
    timer = setTimeout(() => wc.removeListener('did-attach-webview', onAttach), 15000);
  }

  /** Move a torn-off tab to a same-type window under the cursor, or open it in a new one. */
  ipcMain.handle(
    C.TAB_DETACH,
    wrapApp((event, payload) => {
      const src = BrowserWindow.fromWebContents(event.sender);
      if (!src || src.isDestroyed() || !payload || typeof payload !== 'object') return { ok: false };
      const tab = cleanDetachedTab(payload.tab);
      if (!tab) return { ok: false };
      const srcMeta = windowMode.getWindowMeta(src);
      // Window type follows the tab: Tor tab -> Tor window, private window -> private (same partition).
      const mode = payload.tab && payload.tab.mode;
      const kind = mode === 'tor' ? 'tor' : srcMeta.mode === 'private' ? 'private' : 'normal';
      if (mode === 'private' && kind !== 'private') return { ok: false };
      if (kind === 'tor') delete tab.navHistory;
      const x = Number(payload.screenX);
      const y = Number(payload.screenY);
      const hasPoint = Number.isFinite(x) && Number.isFinite(y);

      // Dropped on another Vio window of the same type (and partition): hand the tab over.
      if (hasPoint && kind !== 'tor') {
        const target = BrowserWindow.getAllWindows().find((w) => {
          if (w === src || w.isDestroyed() || !w.isVisible() || w.isMinimized()) return false;
          const b = w.getBounds();
          if (x < b.x || x > b.x + b.width || y < b.y || y > b.y + b.height) return false;
          const m = windowMode.getWindowMeta(w);
          return m.mode === kind && (kind !== 'private' || m.partition === srcMeta.partition);
        });
        if (target) {
          const b = target.getContentBounds();
          armNavRestore(target, tab);
          target.webContents.send(C.TAB_RECEIVE, { tab, x: x - b.x, y: y - b.y });
          target.focus();
          return { ok: true, moved: true };
        }
      }

      const sb = src.getBounds();
      const win = createWindow({
        secondary: true,
        boot: kind === 'normal' ? undefined : kind,
        partition: kind === 'private' ? srcMeta.partition : undefined,
        restoreTabs: [tab],
        bounds: hasPoint ? { x: x - 120, y: y - 16, width: sb.width, height: sb.height } : undefined,
      });
      armNavRestore(win, tab);
      return { ok: true, moved: false };
    }),
  );

  ipcMain.handle(
    C.TAB_CAPTURE,
    wrapApp(async (event, webContentsId) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc || wc.hostWebContents !== event.sender) return null;
      try {
        const img = await wc.capturePage();
        if (!img || img.isEmpty()) return null;
        const small = img.resize({ width: 320, quality: 'good' });
        return `data:image/jpeg;base64,${small.toJPEG(72).toString('base64')}`;
      } catch {
        return null;
      }
    }),
  );

  ipcMain.handle(
    C.PRINT,
    wrapApp(async (_event, webContentsId, opts) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc) return { ok: false, error: 'no-guest' };
      const silent = Boolean(opts && opts.silent);
      try {
        await new Promise((resolve, reject) => {
          wc.print({ silent, printBackground: true }, (success, failureReason) => {
            if (success) resolve(true);
            else reject(new Error(failureReason || 'print-failed'));
          });
        });
        return { ok: true, silent };
      } catch (err) {
        try {
          wc.print({ silent, printBackground: true });
          return { ok: true, mode: 'fire', silent };
        } catch (e2) {
          return { ok: false, error: String(err?.message || e2?.message || err) };
        }
      }
    }),
  );

  ipcMain.handle(
    C.SAVE_PAGE,
    wrapApp(async (event, webContentsId, opts) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc) return { ok: false, error: 'no-guest' };
      const parent = BrowserWindow.fromWebContents(event.sender);
      const suggested = suggestedSaveName(wc, 'html');
      let filePath = opts && typeof opts.forcePath === 'string' ? opts.forcePath : null;
      if (!filePath) {
        const dlg = await dialog.showSaveDialog(parent || undefined, {
          title: 'Zapisz stronę',
          defaultPath: suggested,
          filters: [
            { name: 'Strona WWW', extensions: ['html', 'htm'] },
            { name: 'Wszystkie pliki', extensions: ['*'] },
          ],
        });
        if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
        filePath = dlg.filePath;
      }
      try {
        await wc.savePage(filePath, 'HTMLComplete');
        return { ok: true, filePath };
      } catch (err) {
        return { ok: false, error: String(err?.message || err) };
      }
    }),
  );

  ipcMain.handle(
    C.PRINT_TO_PDF,
    wrapApp(async (event, webContentsId, opts) => {
      const wc = guestWebContentsById(webContentsId);
      if (!wc) return { ok: false, error: 'no-guest' };
      const parent = BrowserWindow.fromWebContents(event.sender);
      const suggested = suggestedSaveName(wc, 'pdf');
      let filePath = opts && typeof opts.forcePath === 'string' ? opts.forcePath : null;
      if (!filePath) {
        const dlg = await dialog.showSaveDialog(parent || undefined, {
          title: 'Zapisz jako PDF',
          defaultPath: suggested,
          filters: [{ name: 'PDF', extensions: ['pdf'] }],
        });
        if (dlg.canceled || !dlg.filePath) return { ok: false, canceled: true };
        filePath = dlg.filePath;
      }
      try {
        const data = await wc.printToPDF({ printBackground: true });
        const fs = require('node:fs');
        fs.writeFileSync(filePath, data);
        return { ok: true, filePath, bytes: data.length };
      } catch (err) {
        return { ok: false, error: String(err?.message || err) };
      }
    }),
  );

  ipcMain.handle(
    C.CERTIFICATE_RESPOND,
    wrapApp((_e, webContentsId, proceed, rememberHost) => {
      const id = Number(webContentsId);
      const res = certificate.respond(id, Boolean(proceed), Boolean(rememberHost));
      certificate.clearPendingHost(id);
      return res;
    }),
  );
}

module.exports = { register };
