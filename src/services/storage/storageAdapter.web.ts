import { StorageAdapter } from './storageAdapter.types';

const memoryFallback = new Map<string, string>();
const KEY_PREFIX = 'cleanmail_v1_';

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export const storageAdapter: StorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    if (hasLocalStorage()) {
      try {
        return window.localStorage.getItem(`${KEY_PREFIX}${key}`);
      } catch {
        return memoryFallback.get(key) ?? null;
      }
    }
    return memoryFallback.get(key) ?? null;
  },

  async setItem(key: string, value: string): Promise<void> {
    memoryFallback.set(key, value);
    if (hasLocalStorage()) {
      try {
        window.localStorage.setItem(`${KEY_PREFIX}${key}`, value);
      } catch {
        // quota or private mode fallback
      }
    }
  },

  async removeItem(key: string): Promise<void> {
    memoryFallback.delete(key);
    if (hasLocalStorage()) {
      try {
        window.localStorage.removeItem(`${KEY_PREFIX}${key}`);
      } catch {
        // ignore
      }
    }
  },

  async clearAll(): Promise<void> {
    memoryFallback.clear();
    if (hasLocalStorage()) {
      try {
        const toRemove: string[] = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && k.startsWith(KEY_PREFIX)) toRemove.push(k);
        }
        for (const k of toRemove) window.localStorage.removeItem(k);
      } catch {
        // ignore
      }
    }
  },
};
