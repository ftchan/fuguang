import { migrateStandaloneMemos } from './standaloneMemos';
import { ensureSyncTables } from './SyncTables';
import { ensureBlockIndex } from './BlockIndex';
import type { SQLiteDatabase } from '../ports';
import { emptyContent, LAB_DOCUMENT_ID, type Draft } from '../domain/document';

export async function initializeDatabase(db: SQLiteDatabase, enableWal = true) {
  await db.execAsync(enableWal ? 'PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;' : 'PRAGMA foreign_keys = ON;');
  const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  if ((version?.user_version ?? 0) > 4) throw new Error('数据库版本较新，请升级浮光笔记。');
  if ((version?.user_version ?? 0) < 2) await db.withExclusiveTransactionAsync(async tx => {
    if ((version?.user_version ?? 0) < 1) {
    await tx.execAsync(`
      CREATE TABLE editor_drafts (
        id TEXT PRIMARY KEY, title TEXT NOT NULL, revision INTEGER NOT NULL,
        content TEXT NOT NULL, updated_at INTEGER NOT NULL
      );
      PRAGMA user_version = 1;
    `);
    }
    await tx.execAsync(`
      CREATE TABLE knowledge_bases (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
        cover TEXT NOT NULL DEFAULT '#c98f5d', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        deleted_at INTEGER, delete_batch_id TEXT
      );
      CREATE TABLE documents (
        id TEXT PRIMARY KEY, knowledge_base_id TEXT NOT NULL REFERENCES knowledge_bases(id),
        title TEXT NOT NULL, type TEXT NOT NULL, presentation TEXT NOT NULL,
        revision INTEGER NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        deleted_at INTEGER, delete_batch_id TEXT, pinned INTEGER NOT NULL DEFAULT 0,
        tags TEXT NOT NULL DEFAULT '[]', search_text TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE document_contents (
        document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
        schema_version INTEGER NOT NULL, revision INTEGER NOT NULL, envelope TEXT NOT NULL
      );
      CREATE TABLE directory_entries (
        id TEXT PRIMARY KEY, knowledge_base_id TEXT NOT NULL REFERENCES knowledge_bases(id),
        parent_id TEXT REFERENCES directory_entries(id),
        document_id TEXT UNIQUE REFERENCES documents(id) ON DELETE CASCADE,
        name TEXT NOT NULL DEFAULT '', position REAL NOT NULL
      );
      CREATE TABLE revisions (
        document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        revision INTEGER NOT NULL, envelope TEXT NOT NULL, title TEXT NOT NULL, created_at INTEGER NOT NULL,
        PRIMARY KEY(document_id, revision)
      );
      CREATE TABLE document_references (
        source_document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
        source_block_id TEXT, target_document_id TEXT NOT NULL, target_block_id TEXT, kind TEXT NOT NULL
      );
      CREATE INDEX references_target ON document_references(target_document_id);
      CREATE TABLE assets (
        id TEXT PRIMARY KEY, hash TEXT NOT NULL UNIQUE, mime TEXT NOT NULL, size INTEGER NOT NULL,
        relative_path TEXT NOT NULL, width INTEGER, height INTEGER, created_at INTEGER NOT NULL
      );
      CREATE TABLE change_log (
        sequence INTEGER PRIMARY KEY AUTOINCREMENT, entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL, revision INTEGER, operation TEXT NOT NULL, created_at INTEGER NOT NULL
      );
      CREATE TABLE view_states (document_id TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE preferences (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE recent_views (document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, viewed_at INTEGER NOT NULL);
      CREATE TABLE search_history (query TEXT PRIMARY KEY, searched_at INTEGER NOT NULL);
      CREATE INDEX documents_library ON documents(knowledge_base_id, deleted_at, updated_at);
      CREATE INDEX directory_parent ON directory_entries(knowledge_base_id, parent_id, position);
      INSERT INTO knowledge_bases(id, name, created_at, updated_at) VALUES ('inbox', '收件箱', 0, 0);
      INSERT INTO preferences(key,value) VALUES ('lightBackground','"yuque"');
      PRAGMA user_version = 2;
    `);
  });
  if ((version?.user_version ?? 0) < 3) await migratePublished(db);
  if ((version?.user_version ?? 0) < 4) await migrateStandaloneMemos(db);
  await ensureListIndexes(db);
}

async function migratePublished(db: SQLiteDatabase) {
  await db.withExclusiveTransactionAsync(async tx => {
    await tx.execAsync(`CREATE TABLE IF NOT EXISTS published_documents (document_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE, revision INTEGER NOT NULL, title TEXT NOT NULL, envelope TEXT NOT NULL, updated_at INTEGER NOT NULL);
      INSERT OR IGNORE INTO published_documents SELECT d.id,d.revision,d.title,c.envelope,d.updated_at FROM documents d JOIN document_contents c ON c.document_id=d.id WHERE d.presentation='note';
      PRAGMA user_version = 3;`);
  });
}

export async function loadDraft(db: SQLiteDatabase): Promise<Draft> {
  const row = await db.getFirstAsync<{
    id: string; title: string; revision: number; content: string; updated_at: number;
  }>('SELECT * FROM editor_drafts WHERE id = ?', LAB_DOCUMENT_ID);
  return row ? {
    id: row.id, title: row.title, revision: row.revision,
    content: JSON.parse(row.content), updatedAt: row.updated_at,
  } : { id: LAB_DOCUMENT_ID, title: '', revision: 0, content: emptyContent, updatedAt: Date.now() };
}

export async function saveDraft(db: SQLiteDatabase, draft: Draft): Promise<void> {
  const result = await db.runAsync(`
    INSERT INTO editor_drafts (id, title, revision, content, updated_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET title=excluded.title, revision=excluded.revision,
      content=excluded.content, updated_at=excluded.updated_at
    WHERE excluded.revision > editor_drafts.revision
  `, draft.id, draft.title, draft.revision, JSON.stringify(draft.content), draft.updatedAt);
  if (result.changes === 0) throw new Error('草稿修订冲突，请保留当前内容并重试。');
}

async function ensureListIndexes(db: SQLiteDatabase) {
  await ensureBlockIndex(db);
  await ensureSyncTables(db);
  await db.runAsync("UPDATE sync_tasks SET state='queued' WHERE state='uploading'");
  await db.execAsync(`CREATE INDEX IF NOT EXISTS documents_page_updated ON documents(deleted_at,pinned DESC,updated_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS documents_page_created ON documents(presentation,deleted_at,pinned DESC,created_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS documents_page_recent ON documents(deleted_at,updated_at DESC,id DESC);`);
}
