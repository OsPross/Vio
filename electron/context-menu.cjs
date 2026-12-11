/**
 * Native page context menu for guest webContents (webview tabs).
 * Prefer native Menu for reliability; React chrome menus stay in renderer.
 */
const { Menu, clipboard, nativeImage, dialog, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');
const { t } = require('./lib/locale.cjs');

const CTX_LOG = process.env.DJXXR_CTX_LOG !== '0';

function ctxLog(...args) {
  if (CTX_LOG) console.log('[ctx-menu]', ...args);
}

/** @typedef {{
 *   getMainWindow: () => import('electron').BrowserWindow | null,
 *   isTor: (wc: Electron.WebContents) => boolean,
 *   isPrivate?: (wc: Electron.WebContents) => boolean,
 *   openUrl: (url: string, opts?: { tor?: boolean, private?: boolean, background?: boolean }) => void,
 *   askRenderer: (action: string, payload?: Record<string, unknown>) => void,
 *   canInspect?: () => boolean,
 * }} CtxDeps */

function hostWindowForGuest(wc) {
  try {
    const host = typeof wc.getOwnerBrowserWindow === 'function' ? wc.getOwnerBrowserWindow() : null;
    if (host && !host.isDestroyed()) return host;
  } catch {
    /* */
  }
  try {
    if (wc.hostWebContents && !wc.hostWebContents.isDestroyed()) {
      const w = BrowserWindow.fromWebContents(wc.hostWebContents);
      if (w && !w.isDestroyed()) return w;
    }
  } catch {
    /* */
  }
  try {
    const w = BrowserWindow.fromWebContents(wc);
    if (w && !w.isDestroyed()) return w;
  } catch {
    /* */
  }
  return BrowserWindow.getFocusedWindow();
}

/**
 * @param {Electron.WebContents} wc
 * @param {CtxDeps} deps
 */
function attachContextMenu(wc, deps) {
  if (!wc || wc.isDestroyed()) return;
  if (wc.__djxxrCtxMenu) {
    ctxLog('skip attach — already wired', wc.id);
    return;
  }
  wc.__djxxrCtxMenu = true;
  ctxLog('attach', { id: wc.id, url: (() => { try { return wc.getURL(); } catch { return ''; } })() });

  // Spellcheck for guest editing — Tor stays off (dictionary download risk)
  try {
    const spellcheck = require('./spellcheck.cjs');
    const tor = Boolean(typeof deps?.isTor === 'function' && deps.isTor(wc));
    spellcheck.applyToWebContents(wc, { tor });
  } catch {
    /* */
  }

  wc.on('context-menu', (event, params) => {
    ctxLog('handler fire', {
      id: wc.id,
      mediaType: params?.mediaType,
      hasLink: Boolean(params?.linkURL),
      hasImg: Boolean(params?.hasImageContents || params?.srcURL),
      editable: Boolean(params?.isEditable),
      selection: Boolean(params?.selectionText),
      x: params?.x,
      y: params?.y,
    });
    try {
      event.preventDefault();
    } catch {
      /* */
    }
    showGuestContextMenu(wc, params, deps);
  });
}

/**
 * Edit menu for chrome UI inputs (omnibox fallback / settings / passwords fields).
 * @param {Electron.WebContents} wc
 */
function attachChromeEditMenu(wc) {
  if (!wc || wc.isDestroyed() || wc.__djxxrChromeEditMenu) return;
  wc.__djxxrChromeEditMenu = true;
  wc.on('context-menu', (event, params) => {
    // Guest webviews have their own menu; chrome page only.
    if (wc.getType && wc.getType() === 'webview') return;
    const editable = Boolean(params.isEditable);
    const hasSelection = Boolean(params.selectionText && params.selectionText.trim());
    if (!editable && !hasSelection) return;
    try {
      event.preventDefault();
    } catch {
      /* */
    }
    ctxLog('chrome edit menu', { editable, hasSelection });
    const template = [];
    if (editable) {
      template.push(
        { role: 'cut', label: t('menu.cut'), enabled: hasSelection },
        { role: 'copy', label: t('menu.copy'), enabled: hasSelection },
        { role: 'paste', label: t('menu.paste') },
        { type: 'separator' },
        { role: 'selectAll', label: t('menu.selectAll') },
      );
    } else if (hasSelection) {
      template.push({ role: 'copy', label: t('menu.copy') });
    }
    if (params.dictionarySuggestions?.length) {
      template.push({ type: 'separator' });
      for (const s of params.dictionarySuggestions.slice(0, 5)) {
        template.push({
          label: s,
          click: () => wc.replaceMisspelling(s),
        });
      }
    }
    if (!template.length) return;
    const win = BrowserWindow.fromWebContents(wc);
    Menu.buildFromTemplate(template).popup({
      window: win && !win.isDestroyed() ? win : undefined,
    });
  });
}

/**
 * @param {Electron.WebContents} wc
 * @param {Electron.ContextMenuParams} params
 * @param {CtxDeps} deps
 */
function showGuestContextMenu(wc, params, deps) {
  if (!wc || wc.isDestroyed()) return;
  const tor = Boolean(deps.isTor(wc));
  const priv = !tor && Boolean(deps.isPrivate?.(wc));
  const win = hostWindowForGuest(wc) || deps.getMainWindow?.();
  ctxLog('popup', {
    winId: win && !win.isDestroyed() ? win.id : null,
    tor,
    priv,
  });
  const openSame = (url, extra = {}) =>
    deps.openUrl(url, { tor, private: priv, ...extra });
  const hasLink = Boolean(params.linkURL);
  const hasImg =
    params.mediaType === 'image' ||
    Boolean(params.hasImageContents) ||
    (Boolean(params.srcURL) && /\.(png|jpe?g|gif|webp|svg|bmp|ico)(\?|$)/i.test(params.srcURL));
  const hasMedia = params.mediaType === 'video' || params.mediaType === 'audio';
  const hasSelection = Boolean(params.selectionText && params.selectionText.trim());
  const isEditable = Boolean(params.isEditable);
  const selection = (params.selectionText || '').trim();
  const lookLikeUrl = /^(https?:\/\/|www\.)/i.test(selection) || /^[\w.-]+\.[a-z]{2,}([/:?].*)?$/i.test(selection);

  /** @type {Electron.MenuItemConstructorOptions[]} */
  const template = [];

  const pushSep = () => {
    if (template.length && template[template.length - 1].type !== 'separator') {
      template.push({ type: 'separator' });
    }
  };

  // —— Link ——
  if (hasLink) {
    template.push(
      {
        label: tor ? t('menu.openLinkTorTab') : t('menu.openLinkNewTab'),
        click: () => openSame(params.linkURL, { background: false }),
      },
      {
        label: t('menu.openLinkBackground'),
        click: () => openSame(params.linkURL, { background: true }),
      },
    );
    // Tor never offers a way out to a non-Tor window.
    if (!tor) {
      if (!priv) {
        template.push({
          label: t('menu.openLinkPrivate'),
          click: () => deps.askRenderer('open-private-window', { url: params.linkURL }),
        });
      }
      template.push({
        label: t('menu.openLinkTor'),
        click: () => deps.openUrl(params.linkURL, { tor: true }),
      });
    }
    template.push(
      { type: 'separator' },
      {
        id: 'vio:copy-link',
        label: t('menu.copyLinkAddress'),
        click: () => clipboard.writeText(params.linkURL),
      },
      {
        label: t('menu.saveLinkAs'),
        click: () => {
          try {
            wc.session.downloadURL(params.linkURL);
          } catch (err) {
            console.error('[ctx] save link', err);
          }
        },
      },
    );
    pushSep();
  }

  // —— Image ——
  if (hasImg && params.srcURL) {
    const imgUrl = params.srcURL;
    template.push(
      {
        label: t('menu.openImageNewTab'),
        click: () => openSame(imgUrl),
      },
      {
        label: t('menu.saveImageAs'),
        click: () => {
          try {
            // Same session/partition as this guest (Tor-safe)
            wc.session.downloadURL(imgUrl);
          } catch (err) {
            console.error('[ctx] save image', err);
          }
        },
      },
      {
        label: t('menu.copyImage'),
        click: () => {
          try {
            wc.copyImageAt(params.x, params.y);
          } catch (err) {
            console.error('[ctx] copyImageAt', err);
          }
        },
      },
      {
        id: 'vio:copy-link',
        label: t('menu.copyImageAddress'),
        click: () => clipboard.writeText(imgUrl),
      },
      {
        label: t('menu.searchImageGoogleLens'),
        enabled: !tor && /^https?:/i.test(imgUrl),
        click: () => {
          const lens = `https://lens.google.com/uploadbyurl?url=${encodeURIComponent(imgUrl)}`;
          deps.openUrl(lens, { tor: false });
        },
      },
    );
    pushSep();
  }

  // —— Video / audio ——
  if (hasMedia) {
    const mediaUrl = params.srcURL || '';
    template.push(
      {
        label: t('menu.mediaPlayPause'),
        click: () => {
          wc
            .executeJavaScript(
              `(() => { const el = document.elementFromPoint(${params.x}, ${params.y})?.closest?.('video,audio'); if (el) { if (el.paused) el.play(); else el.pause(); } })()`,
              true,
            )
            .catch(() => {});
        },
      },
      {
        label: t('menu.mediaMute'),
        click: () => {
          wc
            .executeJavaScript(
              `(() => { const el = document.elementFromPoint(${params.x}, ${params.y})?.closest?.('video,audio'); if (el) el.muted = !el.muted; })()`,
              true,
            )
            .catch(() => {});
        },
      },
      {
        label: t('menu.mediaLoop'),
        click: () => {
          wc
            .executeJavaScript(
              `(() => { const el = document.elementFromPoint(${params.x}, ${params.y})?.closest?.('video,audio'); if (el) el.loop = !el.loop; })()`,
              true,
            )
            .catch(() => {});
        },
      },
      {
        label: t('menu.mediaShowControls'),
        click: () => {
          wc
            .executeJavaScript(
              `(() => { const el = document.elementFromPoint(${params.x}, ${params.y})?.closest?.('video,audio'); if (el) el.controls = true; })()`,
              true,
            )
            .catch(() => {});
        },
      },
      {
        label: t('menu.pictureInPicture'),
        enabled: params.mediaType === 'video',
        click: () => {
          wc
            .executeJavaScript(
              `(() => { const el = document.elementFromPoint(${params.x}, ${params.y})?.closest?.('video'); if (el && document.pictureInPictureEnabled) { if (document.pictureInPictureElement) document.exitPictureInPicture(); else el.requestPictureInPicture(); } })()`,
              true,
            )
            .catch(() => {});
        },
      },
      {
        label: params.mediaType === 'audio' ? t('menu.saveAudioAs') : t('menu.saveVideoAs'),
        enabled: Boolean(mediaUrl),
        click: () => {
          try {
            if (mediaUrl) wc.session.downloadURL(mediaUrl);
          } catch (err) {
            console.error('[ctx] save media', err);
          }
        },
      },
      {
        label: t('menu.copyMediaAddress'),
        enabled: Boolean(mediaUrl),
        click: () => clipboard.writeText(mediaUrl),
      },
    );
    pushSep();
  }

  // —— Selection ——
  if (hasSelection && !isEditable) {
    template.push({
      label: t('menu.copySelection'),
      role: 'copy',
      accelerator: 'CmdOrCtrl+C',
    });
    template.push({
      id: 'vio:search',
      label: t('menu.searchSelection', {
        q: `${selection.slice(0, 32)}${selection.length > 32 ? '…' : ''}`,
      }),
      click: () => deps.askRenderer('search-selection', { text: selection, tor, private: priv }),
    });
    if (lookLikeUrl) {
      const url = /^https?:\/\//i.test(selection) ? selection : `https://${selection}`;
      template.push({
        label: t('menu.openSelectionAsLink'),
        click: () => openSame(url),
      });
    }
    pushSep();
  }

  // —— Editable ——
  if (isEditable) {
    const suggestions = Array.isArray(params.dictionarySuggestions)
      ? params.dictionarySuggestions.slice(0, 6)
      : [];
    for (const word of suggestions) {
      template.push({
        label: word,
        click: () => {
          try {
            wc.replaceMisspelling(word);
          } catch {
            /* */
          }
        },
      });
    }
    if (params.misspelledWord) {
      template.push({
        label: t('menu.addToDictionary'),
        click: () => {
          try {
            wc.session.addWordToSpellCheckerDictionary(params.misspelledWord);
          } catch {
            /* */
          }
        },
      });
    }
    if (suggestions.length || params.misspelledWord) pushSep();

    template.push(
      { label: t('menu.undo'), role: 'undo', accelerator: 'CmdOrCtrl+Z', enabled: params.editFlags?.canUndo !== false },
      { label: t('menu.redo'), role: 'redo', accelerator: 'CmdOrCtrl+Y', enabled: params.editFlags?.canRedo !== false },
      { type: 'separator' },
      { label: t('menu.cut'), role: 'cut', accelerator: 'CmdOrCtrl+X', enabled: params.editFlags?.canCut !== false },
      { label: t('menu.copy'), role: 'copy', accelerator: 'CmdOrCtrl+C', enabled: params.editFlags?.canCopy !== false },
      { label: t('menu.paste'), role: 'paste', accelerator: 'CmdOrCtrl+V', enabled: params.editFlags?.canPaste !== false },
      {
        label: t('menu.pastePlainText'),
        accelerator: 'CmdOrCtrl+Shift+V',
        enabled: params.editFlags?.canPaste !== false,
        click: () => {
          try {
            const { clipboard } = require('electron');
            const text = clipboard.readText();
            if (text) wc.insertText(text);
          } catch {
            try {
              wc.paste();
            } catch {
              /* */
            }
          }
        },
      },
      {
        label: t('menu.selectAll'),
        role: 'selectAll',
        accelerator: 'CmdOrCtrl+A',
        enabled: params.editFlags?.canSelectAll !== false,
      },
    );
    pushSep();
  }

  // —— Navigation / page ——
  template.push(
    {
      label: t('menu.goBack'),
      accelerator: 'Alt+Left',
      enabled: wc.canGoBack(),
      click: () => wc.goBack(),
    },
    {
      label: t('menu.goForward'),
      accelerator: 'Alt+Right',
      enabled: wc.canGoForward(),
      click: () => wc.goForward(),
    },
    {
      label: t('menu.reload'),
      accelerator: 'CmdOrCtrl+R',
      click: () => wc.reload(),
    },
    { type: 'separator' },
    {
      label: t('menu.savePageAs'),
      accelerator: 'CmdOrCtrl+S',
      click: async () => {
        const parent = win && !win.isDestroyed() ? win : BrowserWindow.getFocusedWindow();
        const { canceled, filePath } = await dialog.showSaveDialog(parent || undefined, {
          title: t('main.savePage'),
          defaultPath: 'page.html',
          filters: [
            { name: t('menu.filterWebPage'), extensions: ['html', 'htm'] },
            { name: t('menu.filterAllFiles'), extensions: ['*'] },
          ],
        });
        if (canceled || !filePath) return;
        try {
          await wc.savePage(filePath, 'HTMLComplete');
        } catch (err) {
          console.error('[ctx] savePage', err);
        }
      },
    },
    {
      label: t('menu.print'),
      accelerator: 'CmdOrCtrl+P',
      click: () => {
        try {
          wc.print({ printBackground: true });
        } catch (err) {
          console.error('[ctx] print', err);
        }
      },
    },
    {
      label: t('menu.viewPageSource'),
      accelerator: 'CmdOrCtrl+U',
      click: () => {
        let url = '';
        try {
          url = wc.getURL();
        } catch {
          /* */
        }
        if (!url || url === 'about:blank') return;
        const src = url.startsWith('view-source:') ? url : `view-source:${url}`;
        openSame(src);
      },
    },
  );

  if (deps.canInspect?.()) {
    template.push({
      label: t('menu.inspect'),
      accelerator: 'CmdOrCtrl+Shift+I',
      click: () => {
        try {
          wc.inspectElement(params.x, params.y);
          if (!wc.isDevToolsOpened()) wc.openDevTools({ mode: 'detach' });
        } catch (err) {
          console.error('[ctx] inspect', err);
        }
      },
    });
  }

  try {
    const extensions = require('./extensions.cjs');
    const extItems = extensions.getContextMenuItems?.(wc, params) || [];
    if (extItems.length) {
      template.push({ type: 'separator' });
      for (const it of extItems) template.push(it);
    }
  } catch {
    /* */
  }

  const menu = Menu.buildFromTemplate(template);
  const popupWin = win && !win.isDestroyed() ? win : undefined;
  // Webview tabs get the Vio-styled menu drawn by the app; other guests stay native.
  const host = wc.hostWebContents;
  if (host && !host.isDestroyed()) {
    menuSeq += 1;
    pendingMenus.set(host.id, { token: menuSeq, menu, wc, win: popupWin, params });
    ctxLog('page menu', { items: template.length, host: host.id });
    host.send('shell:page-menu', {
      token: menuSeq,
      webContentsId: wc.id,
      x: params.x,
      y: params.y,
      items: serializeItems(menu.items),
    });
    return;
  }
  // Do NOT pass guest-relative x/y as window coordinates — menu lands off-screen.
  // Electron defaults to current cursor position when x/y omitted.
  ctxLog('Menu.popup', { items: template.length, winId: popupWin?.id });
  try {
    menu.popup({ window: popupWin });
  } catch (err) {
    console.error('[ctx-menu] popup failed', err);
  }
}

/** Last menu shown per app window: clicks are run against these real MenuItems. */
const pendingMenus = new Map();
let menuSeq = 0;

function serializeItems(items) {
  return items.map((item, index) => {
    let icon;
    try {
      if (item.icon && typeof item.icon.resize === 'function' && !item.icon.isEmpty()) {
        icon = item.icon.resize({ width: 16, height: 16 }).toDataURL();
      }
    } catch {
      /* */
    }
    return {
      index,
      type: item.type,
      label: item.label || '',
      enabled: item.enabled !== false,
      visible: item.visible !== false,
      checked: Boolean(item.checked),
      accelerator: typeof item.accelerator === 'string' ? item.accelerator : '',
      tag: String(item.id || '').startsWith('vio:') ? item.id.slice(4) : '',
      icon,
      items: item.submenu ? serializeItems(item.submenu.items) : undefined,
    };
  });
}

/**
 * Run a click made in the app-drawn menu.
 * @param {Electron.WebContents} sender app window that showed the menu
 * @param {number} token
 * @param {number[]} path item indexes (submenus nest)
 * @param {{x?: number, y?: number}} [offset] where the page starts inside the window
 */
function runPageMenuItem(sender, token, path, offset) {
  const pending = pendingMenus.get(sender.id);
  if (!pending || pending.token !== token || !Array.isArray(path)) return { ok: false };
  let items = pending.menu.items;
  let item = null;
  for (const index of path) {
    item = items?.[index];
    if (!item) return { ok: false };
    items = item.submenu?.items;
  }
  const { wc, win } = pending;
  if (!item || item.enabled === false || wc.isDestroyed()) return { ok: false };
  pendingMenus.delete(sender.id);
  try {
    // params.x/y arrive in window coordinates; the click handlers read them as page ones.
    const { params } = pending;
    params.x = Math.max(0, Math.round(params.x - (Number(offset?.x) || 0)));
    params.y = Math.max(0, Math.round(params.y - (Number(offset?.y) || 0)));
    wc.focus();
    item.click({}, win, wc);
  } catch (err) {
    console.error('[ctx-menu] run', err);
    return { ok: false };
  }
  return { ok: true };
}

module.exports = {
  attachContextMenu,
  attachChromeEditMenu,
  showGuestContextMenu,
  runPageMenuItem,
  hostWindowForGuest,
};
