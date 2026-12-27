import type { SQLiteDatabase } from '../ports';
export async function ensureSyncTables(db: SQLiteDatabase) {
  await db.execAsync(`CREATE TABLE IF NOT EXISTS sync_tasks(target TEXT NOT NULL,entity_key TEXT NOT NULL,hash TEXT NOT NULL,revision INTEGER,state TEXT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,error TEXT,updated_at INTEGER NOT NULL,PRIMARY KEY(target,entity_key));
    CREATE TABLE IF NOT EXISTS sync_pending(target TEXT PRIMARY KEY,expected TEXT NOT NULL,entities TEXT NOT NULL,remote_index TEXT NOT NULL,journal TEXT,created_at INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_conflicts(id TEXT PRIMARY KEY,document_id TEXT NOT NULL,copy_id TEXT NOT NULL,created_at INTEGER NOT NULL,resolved_at INTEGER);
    CREATE TABLE IF NOT EXISTS sync_entity_cache(entity_key TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_object_cache(hash TEXT PRIMARY KEY,payload TEXT NOT NULL);
    CREATE TRIGGER IF NOT EXISTS sync_document_created AFTER INSERT ON documents BEGIN
      INSERT OR IGNORE INTO sync_tasks SELECT target,'document/'||NEW.id,'',NEW.revision,'queued',0,NULL,NEW.updated_at FROM sync_tasks GROUP BY target;
    END;
    CREATE TRIGGER IF NOT EXISTS sync_document_changed AFTER UPDATE ON documents BEGIN
      UPDATE sync_tasks SET state='queued',revision=NEW.revision,error=NULL WHERE entity_key='document/'||NEW.id;
    END;
    CREATE TRIGGER IF NOT EXISTS sync_document_removed AFTER DELETE ON documents BEGIN
      UPDATE sync_tasks SET state='queued',revision=NULL,error=NULL WHERE entity_key='document/'||OLD.id;
    END;
    CREATE TRIGGER IF NOT EXISTS sync_published_created AFTER INSERT ON published_documents BEGIN
      UPDATE sync_tasks SET state='queued',error=NULL WHERE entity_key='document/'||NEW.document_id;
    END;
    CREATE TRIGGER IF NOT EXISTS sync_published_changed AFTER UPDATE ON published_documents BEGIN
      UPDATE sync_tasks SET state='queued',error=NULL WHERE entity_key='document/'||NEW.document_id;
    END;`);
}
