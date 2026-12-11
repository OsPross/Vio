'use strict';
/**
 * electron-builder afterPack hook: puts Vio's own uninstall window (vio-uninstall.exe)
 * next to Vio.exe, so NSIS installs, updates and removes it like any program file.
 */
const path = require('path');
const { compile } = require('./build-custom-installer.cjs');

module.exports = async (context) => {
  if (context.electronPlatformName !== 'win32') return;
  compile({ out: path.join(context.appOutDir, 'vio-uninstall.exe'), mode: 'uninstall' });
};
