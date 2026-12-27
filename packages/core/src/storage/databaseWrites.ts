import type { SQLiteDatabase } from '../ports';

const connections = new WeakMap<SQLiteDatabase, SQLiteDatabase>();

// Expo's exclusive transactions open a separate connection. Queue whole
// transactions together with primary-connection writes to avoid WAL snapshot
// upgrades racing page preferences, browsing history and autosaves.
export function serializeDatabaseWrites(db: SQLiteDatabase): SQLiteDatabase {
  const existing = connections.get(db);
  if (existing) return existing;
  let tail: Promise<unknown> = Promise.resolve();
  const queued = new Set(['runAsync', 'execAsync', 'withExclusiveTransactionAsync']);
  const proxy = new Proxy(db, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      if (!queued.has(String(key))) return value.bind(target);
      return (...args: unknown[]) => {
        // Keep the transaction's own handle unwrapped: its statements must run
        // inside this queue entry, never wait behind their own transaction.
        const result = tail.then(() => value.apply(target, args));
        tail = result.catch(() => {});
        return result;
      };
    },
  });
  connections.set(db, proxy);
  connections.set(proxy, proxy);
  return proxy;
}
