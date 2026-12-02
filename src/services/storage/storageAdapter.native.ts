import * as SQLite from 'expo-sqlite';
import { StorageAdapter } from './storageAdapter.types';

const memoryFallback = new Map<string, string>();
let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function getDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('cleanmail.db');
      await db.execAsync(
        'CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);'
      );
      return db;
    })();
  }
  return dbPromise;
}

export const storageAdapter: StorageAdapter = {
  async getItem(key: string): Promise<string | null> {
    try {
      const db = await getDb();
      const row = await db.getFirstAsync<{ value: string }>(
        'SELECT value FROM app_state WHERE key = ?;',
        [key]
      );
      return row?.value ?? memoryFallback.get(key) ?? null;
    } catch {
      return memoryFallback.get(key) ?? null;
    }
  },

  async setItem(key: string, value: string): Promise<void> {
    memoryFallback.set(key, value);
    try {
      const db = await getDb();
      await db.runAsync(
        'INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value;',
        [key, value]
      );
    } catch {
      // keep in-memory fallback
    }
  },

  async removeItem(key: string): Promise<void> {
    memoryFallback.delete(key);
    try {
      const db = await getDb();
      await db.runAsync('DELETE FROM app_state WHERE key = ?;', [key]);
    } catch {
      // ignore
    }
  },

  async clearAll(): Promise<void> {
    memoryFallback.clear();
    try {
      const db = await getDb();
      await db.runAsync('DELETE FROM app_state;');
    } catch {
      // ignore
    }
  },
};
