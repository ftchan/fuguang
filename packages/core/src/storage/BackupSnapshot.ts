import type { SQLiteDatabase, SQLiteBindValue } from '../ports';
export const backupTables = ['knowledge_bases', 'documents', 'document_contents', 'directory_entries', 'revisions', 'document_references', 'assets', 'change_log', 'view_states', 'preferences', 'recent_views', 'search_history', 'published_documents', 'editor_drafts'] as const;
export type BackupSnapshot = { table: typeof backupTables[number]; columns: string[]; rows: Record<string, SQLiteBindValue>[] }[];
export async function readBackupSnapshot(source: SQLiteDatabase, destination: SQLiteDatabase): Promise<BackupSnapshot> {
  const integrity = await source.getFirstAsync<{ quick_check: string }>('PRAGMA quick_check');
  if (integrity?.quick_check !== 'ok') throw new Error('备份数据库完整性检查失败');
  const result: BackupSnapshot = [];
  for (const table of backupTables) {
    const expected = await destination.getAllAsync<{ name: string }>(`PRAGMA table_info("${table}")`), actual = await source.getAllAsync<{ name: string }>(`PRAGMA table_info("${table}")`);
    if (!expected.length || expected.length !== actual.length || expected.some((col, i) => col.name !== actual[i].name)) throw new Error(`备份结构不兼容：${table}`);
    result.push({ table, columns: expected.map(c => c.name), rows: await source.getAllAsync(`SELECT * FROM "${table}"`) });
  }
  return result;
}
export async function replaceBackupSnapshot(tx: SQLiteDatabase, snapshot: BackupSnapshot) {
  await tx.execAsync('PRAGMA defer_foreign_keys=ON');
  // Derived indexes and transport work belong to the replaced local database.
  for (const table of ['block_index','block_index_state','sync_tasks','sync_pending','sync_conflicts','sync_object_cache','sync_entity_cache']) await tx.execAsync(`DELETE FROM ${table}`);
  for (const { table } of [...snapshot].reverse()) await tx.execAsync(`DELETE FROM "${table}"`);
  for (const { table, columns, rows } of snapshot) {
    const sql = `INSERT INTO "${table}" (${columns.map(name => `"${name}"`).join(',')}) VALUES (${columns.map(() => '?').join(',')})`;
    for (const row of rows) await tx.runAsync(sql, ...columns.map(name => row[name]));
  }
  const violations = await tx.getAllAsync('PRAGMA foreign_key_check');
  if (violations.length) throw new Error('备份存在无效数据关联，已取消恢复');
}

/** sqlite3_deserialize needs rollback-mode header bytes, even for serialized WAL snapshots.
 * https://www.sqlite.org/c3ref/deserialize.html */
export function prepareSerializedDatabase(bytes: Uint8Array) {
  const signature = 'SQLite format 3\0';
  if (bytes.length < 100 || [...signature].some((char, i) => bytes[i] !== char.charCodeAt(0))) throw new Error('备份中的数据库格式无效');
  const copy = new Uint8Array(bytes);
  copy[18] = 1; copy[19] = 1;
  return copy;
}
