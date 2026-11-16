'use strict';

/** webContents.id set — guests used only for Shift+hover link preview (no history). */
const ids = new Set();
/**
 * will-attach-webview saw data-djxxr-link-preview before web-contents-created.
 * Each entry expires: a preview closed before its guest was created used to leave the
 * counter raised, and the next normal tab was then treated as a preview (no history).
 * @type {number[]}
 */
let pendingAttach = [];
const PENDING_TTL_MS = 3000;

function dropExpired(now = Date.now()) {
  pendingAttach = pendingAttach.filter((at) => now - at < PENDING_TTL_MS);
}

function expectAttach(now = Date.now()) {
  dropExpired(now);
  pendingAttach.push(now);
  return { ok: true, pending: pendingAttach.length };
}

/** Call from web-contents-created for type=webview; registers if a preview attach is pending. */
function claimPending(id, now = Date.now()) {
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return { ok: false };
  dropExpired(now);
  if (!pendingAttach.length) return { ok: false, pending: false };
  pendingAttach.shift();
  ids.add(n);
  return { ok: true, id: n, pending: true };
}

function register(id) {
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return { ok: false };
  ids.add(n);
  return { ok: true, id: n };
}

function unregister(id) {
  const n = Number(id);
  if (!Number.isFinite(n) || n <= 0) return { ok: false };
  ids.delete(n);
  return { ok: true, id: n };
}

function has(id) {
  const n = Number(id);
  return Number.isFinite(n) && ids.has(n);
}

function clear() {
  ids.clear();
  pendingAttach = [];
}

module.exports = {
  PENDING_TTL_MS,
  expectAttach,
  claimPending,
  register,
  unregister,
  has,
  clear,
};
