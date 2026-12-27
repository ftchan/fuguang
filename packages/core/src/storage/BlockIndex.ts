import type { SQLiteDatabase } from '../ports';
import type { ContentEnvelope } from '../domain/document';
import { collectBlocks } from '../domain/knowledge';
export async function ensureBlockIndex(db: SQLiteDatabase) {
  await db.execAsync(`CREATE TABLE IF NOT EXISTS block_index(document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, version TEXT NOT NULL, block_id TEXT NOT NULL, type TEXT NOT NULL, text TEXT NOT NULL, level INTEGER NOT NULL, position INTEGER NOT NULL, PRIMARY KEY(document_id,version,block_id));
    CREATE TABLE IF NOT EXISTS block_index_state(document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE, version TEXT NOT NULL, envelope TEXT NOT NULL, PRIMARY KEY(document_id,version));`);
}
export async function indexBlocks(db: SQLiteDatabase, id: string, version: 'draft' | 'published', content: ContentEnvelope) {
  // Rebuildable derived data, never a second content source or remote entity.
  await db.runAsync('DELETE FROM block_index WHERE document_id=? AND version=?', id, version);
  for (const b of collectBlocks(content.payload)) await db.runAsync('INSERT INTO block_index VALUES(?,?,?,?,?,?,?)', id, version, b.blockId, b.type, b.text, b.level, b.order);
  // Revision numbers alone are insufficient after restoring a different backup.
  await db.runAsync('INSERT INTO block_index_state VALUES(?,?,?) ON CONFLICT(document_id,version) DO UPDATE SET envelope=excluded.envelope', id, version, JSON.stringify(content));
}
