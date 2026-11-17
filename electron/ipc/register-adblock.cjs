'use strict';

const C = require('./channels.cjs');

function register(deps) {
  const { ipcMain, wrapApp, wrapAppOrGuest, adblock } = deps;

  ipcMain.handle(
    C.ADBLOCK_CONFIG,
    wrapApp((_e, next) => {
      if (next && typeof next === 'object') return adblock.setConfig(next);
      return adblock.getStatus();
    }),
  );

  ipcMain.handle(C.ADBLOCK_STATUS, wrapApp(() => adblock.getStatus()));
  // Sync, from the session frame preload (adblock-document-start-preload.cjs) of guest
  // pages — not exposed on window.shell. Returns public filter data only.
  ipcMain.on(C.ADBLOCK_DOCUMENT_START, (event, url) => {
    try {
      event.returnValue = adblock.getDocumentStartCosmetics(event, typeof url === 'string' ? url : '');
    } catch {
      event.returnValue = { styles: '', scripts: [] };
    }
  });
  ipcMain.handle(C.ADBLOCK_COSMETIC, wrapAppOrGuest(() => adblock.getCosmeticCss()));
  ipcMain.handle(
    C.ADBLOCK_PAGE_SCRIPT,
    wrapAppOrGuest((_e, pageUrl) => adblock.getPageScript(typeof pageUrl === 'string' ? pageUrl : '')),
  );
  ipcMain.handle(
    C.ADBLOCK_CLEAR_STATS,
    wrapApp(() => adblock.clearStats()),
  );
  ipcMain.handle(
    C.ADBLOCK_UPDATE_LISTS,
    wrapApp(async () => {
      const r = await adblock.init({ force: true, updateLists: true });
      return { ...adblock.getStatus(), init: r };
    }),
  );
}

module.exports = { register };
