import type { SQLiteDatabase } from '../ports';

// Rebuild only the document metadata. Dropping a referenced table with foreign
// keys enabled would cascade into content, history and published versions.
export async function migrateStandaloneMemos(db: SQLiteDatabase) {
  await db.execAsync('PRAGMA foreign_keys=OFF');
  try {
    await db.withExclusiveTransactionAsync(async tx => {
      if ((await tx.getFirstAsync<{ user_version: number }>('PRAGMA user_version'))?.user_version === 4) return;
      if ((await tx.getFirstAsync<{ foreign_keys: number }>('PRAGMA foreign_keys'))?.foreign_keys !== 0)
        throw new Error('无法安全升级小记存储，请重启后重试');
      await tx.execAsync(`
        CREATE TABLE documents_v4 (
          id TEXT PRIMARY KEY, knowledge_base_id TEXT REFERENCES knowledge_bases(id),
          title TEXT NOT NULL, type TEXT NOT NULL, presentation TEXT NOT NULL,
          revision INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
          deleted_at INTEGER, delete_batch_id TEXT, pinned INTEGER NOT NULL DEFAULT 0,
          tags TEXT NOT NULL DEFAULT '[]', search_text TEXT NOT NULL DEFAULT '',
          CHECK ((presentation='memo' AND knowledge_base_id IS NULL)
              OR (presentation='note' AND knowledge_base_id IS NOT NULL))
        );
        INSERT INTO documents_v4
          SELECT id,CASE WHEN presentation='memo' THEN NULL ELSE knowledge_base_id END,
            title,type,presentation,revision,created_at,updated_at,deleted_at,
            delete_batch_id,pinned,tags,search_text
          FROM documents;
        UPDATE directory_entries SET parent_id=NULL WHERE parent_id IN (
          SELECT id FROM directory_entries WHERE document_id IN (SELECT id FROM documents WHERE presentation='memo')
        );
        DELETE FROM directory_entries WHERE document_id IN (SELECT id FROM documents WHERE presentation='memo');
        DROP TABLE documents;
        ALTER TABLE documents_v4 RENAME TO documents;
        CREATE INDEX documents_library ON documents(knowledge_base_id, deleted_at, updated_at);
      `);
      if (await tx.getFirstAsync('PRAGMA foreign_key_check')) throw new Error('小记升级时发现无效数据关联，已取消升级');
      await tx.execAsync('PRAGMA user_version=4');
    });
  } finally {
    await db.execAsync('PRAGMA foreign_keys=ON');
  }
}
