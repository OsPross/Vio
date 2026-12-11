/** Which tabs are loading right now (webview did-start-loading / did-stop-loading). */
import { useSyncExternalStore } from 'react';

const loading = new Set<string>();
const listeners = new Set<() => void>();

export function noteTabLoading(tabId: string, on: boolean): void {
  if (loading.has(tabId) === on) return;
  if (on) loading.add(tabId);
  else loading.delete(tabId);
  for (const l of listeners) l();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function useTabLoading(tabId: string): boolean {
  return useSyncExternalStore(subscribe, () => loading.has(tabId));
}
