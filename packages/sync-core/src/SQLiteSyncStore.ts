import { payloadHash } from './payloadHash';
import { partMime } from './attachments';
import type { ObjectCodec } from './ObjectCodec';
import type { SyncProvider } from './SyncProvider';
import { indexBlocks } from '@yumo/core/storage/BlockIndex.ts';
import { mergeSyncEntities } from './SyncEngine';
import type { FileStore } from '@yumo/core/ports.ts';
import { isLibraryCover } from '@yumo/core/domain/libraryCover.ts';
import type { SQLiteBindValue, SQLiteDatabase } from '@yumo/core/ports.ts';
import { strToU8 } from 'fflate';
import { documentTypes, normalizeSearch, type ContentEnvelope } from '@yumo/core/domain/document.ts';
import { DocumentRepository } from '@yumo/core/storage/DocumentRepository.ts';
import { entity, stableJson, type Entity, type LocalSyncStore, type SyncData, type SyncIndex, type SyncJournalState } from './SyncEngine';
import { hashBytes } from './S3Provider';

type Row = Record<string, SQLiteBindValue>;
const columns = {
  library: ['id', 'name', 'description', 'cover', 'created_at', 'updated_at', 'deleted_at', 'delete_batch_id'],
  group: ['id', 'knowledge_base_id', 'parent_id', 'document_id', 'name', 'position'],
  document: ['id', 'knowledge_base_id', 'title', 'type', 'presentation', 'revision', 'created_at', 'updated_at', 'deleted_at', 'delete_batch_id', 'pinned', 'tags', 'search_text'],
  content: ['document_id', 'schema_version', 'revision', 'envelope'],
  published: ['document_id', 'revision', 'title', 'envelope', 'updated_at'],
  revision: ['document_id', 'revision', 'envelope', 'title', 'created_at'],
  asset: ['id', 'hash', 'mime', 'size', 'relative_path', 'width', 'height', 'created_at'],
} as const;
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
function mapAssets(value: any, aliases: Map<string, string>): any {
  if (Array.isArray(value)) return value.map(item => mapAssets(item, aliases));
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === 'assetId' && typeof item === 'string' ? aliases.get(item) ?? item : key === 'src' && typeof item === 'string' && item.startsWith('asset://') ? `asset://${aliases.get(item.slice(8)) ?? item.slice(8)}` : mapAssets(item, aliases)]));
}
function mapEnvelopes(value: SyncData, aliases: Map<string, string>) {
  for (const row of [value.content, value.published, ...(value.revisions ?? [])]) if (row) row.envelope = stableJson(mapAssets(JSON.parse(row.envelope), aliases));
  return value;
}
function validRow(value: any, names: readonly string[]) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== names.length || names.some(name => !(name in value))) throw new Error('远端记录结构不兼容');
  for (const field of Object.values(value)) if (field !== null && typeof field !== 'string' && !(typeof field === 'number' && Number.isFinite(field))) throw new Error('远端记录字段无效');
}
const validId = (id: any) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const integer = (value: any, minimum = 0) => Number.isSafeInteger(value) && value >= minimum;
function validate(item: Entity) {
  const [kind, id] = item.key.split('/'), value = item.value;
  if (!validId(id)) throw new Error('远端对象标识无效');
  if (kind === 'library') {
    validRow(value, columns.library);
    if (value.id !== id || typeof value.name !== 'string' || typeof value.description !== 'string' || !isLibraryCover(value.cover) || !integer(value.created_at) || !integer(value.updated_at) || (value.deleted_at !== null && !integer(value.deleted_at))) throw new Error('远端知识库数据无效');
  } else if (kind === 'group') {
    validRow(value, columns.group);
    if (value.id !== id || !validId(value.knowledge_base_id) || (value.parent_id !== null && !validId(value.parent_id)) || value.document_id !== null || typeof value.name !== 'string' || typeof value.position !== 'number') throw new Error('远端目录数据无效');
  } else if (kind === 'asset') {
    validRow(value, columns.asset);
    if (value.id !== id || value.hash !== id || !/^[a-f0-9]{64}$/.test(id) || value.relative_path !== `assets/${id}` || typeof value.mime !== 'string' || /[\r\n]/.test(value.mime) || !integer(value.size)) throw new Error('远端附件元数据无效');
  } else if (kind === 'document') {
    if (Object.keys(value).sort().join(',') !== ['content', 'directory', 'document', 'published', 'revisions'].join(',')) throw new Error('远端文档结构较新，请升级后重试');
    validRow(value.document, columns.document); validRow(value.content, columns.content);
    const doc = value.document;
    // Legacy memos arrive with both fields populated. Validate that pair before
    // normalizing it. A missing directory is never valid for a note.
    const standalone = doc.presentation === 'memo' && doc.knowledge_base_id === null && value.directory === null;
    if (!standalone) validRow(value.directory, columns.group);
    if (doc.id !== id || (!standalone && !validId(doc.knowledge_base_id)) || typeof doc.title !== 'string' || typeof doc.type !== 'string' || !['note', 'memo'].includes(doc.presentation) || !integer(doc.revision, 1) || !integer(doc.created_at) || !integer(doc.updated_at) || (doc.deleted_at !== null && !integer(doc.deleted_at)) || ![0, 1].includes(doc.pinned) || typeof doc.search_text !== 'string') throw new Error('远端文档数据无效');
    const tags = JSON.parse(doc.tags); if (!Array.isArray(tags) || tags.some(tag => typeof tag !== 'string')) throw new Error('远端标签无效');
    if (value.content.document_id !== id || value.content.revision !== doc.revision || !integer(value.content.schema_version, 1)) throw new Error('远端正文修订不匹配');
    if (!standalone && (!validId(value.directory.id) || value.directory.document_id !== id || value.directory.knowledge_base_id !== doc.knowledge_base_id || typeof value.directory.name !== 'string' || typeof value.directory.position !== 'number' || (value.directory.parent_id !== null && !validId(value.directory.parent_id)))) throw new Error('远端文档目录无效');
    if (!Array.isArray(value.revisions)) throw new Error('远端历史版本无效');
    const versions = new Set<number>();
    for (const revision of value.revisions) { validRow(revision, columns.revision); if (revision.document_id !== id || !integer(revision.revision, 1) || revision.revision > doc.revision || versions.has(revision.revision) || typeof revision.title !== 'string' || !integer(revision.created_at)) throw new Error('远端历史版本无效'); versions.add(revision.revision); }
    if (value.published !== null) { validRow(value.published, columns.published); if (value.published.document_id !== id || !integer(value.published.revision, 1) || value.published.revision > doc.revision || typeof value.published.title !== 'string' || !integer(value.published.updated_at)) throw new Error('远端发布版本无效'); }
    for (const row of [value.content, value.published, ...value.revisions]) if (row) { const envelope = JSON.parse(row.envelope); if (!envelope || typeof envelope.type !== 'string' || !integer(envelope.schemaVersion, 1) || !envelope.payload || typeof envelope.payload !== 'object') throw new Error('远端内容信封无效'); }
  } else throw new Error('未知同步对象类型');
}

export class SQLiteSyncStore implements LocalSyncStore {
  constructor(private readonly repo: DocumentRepository, private readonly target: string, private readonly files: FileStore, private readonly editing: () => boolean = () => false, readonly codec?: ObjectCodec, readonly lazyAttachments = false) {}
  private receipts?: Promise<Map<string, string>>;
  private async loadReceipts() {
    const prefix = `syncReceipt:${this.target}:`;
    const rows = await this.repo.db.getAllAsync<{key: string; value: string}>(
      'SELECT key,value FROM preferences WHERE substr(key,1,?)=?', prefix.length, prefix);
    const result = new Map<string, string>();
    for (const row of rows) {
      try {
        const tag = JSON.parse(row.value);
        if (typeof tag === 'string' && tag && !/^W\//i.test(tag)) result.set(row.key.slice(prefix.length), tag);
      } catch { /* An invalid receipt requires normal remote verification. */ }
    }
    return result;
  }
  async receipt(key: string) {
    this.receipts ??= this.loadReceipts();
    return (await this.receipts).get(key) ?? null;
  }
  async remember(key: string, tag: string) {
    if (!tag || /^W\//i.test(tag) || tag.length > 512 || /[\r\n]/.test(tag)) return;
    await this.repo.setPreference(`syncReceipt:${this.target}:${key}`, tag);
    if (this.receipts) (await this.receipts).set(key, tag);
  }
  private makeEntity(key: string, value: SyncData) { return this.codec ? this.codec.encode(key, value) : entity(key, value); }
  async uploadParts(item: Entity, provider: SyncProvider) { await this.codec?.upload(item, provider); }
  async journalState() {
    const staged = await this.repo.db.getFirstAsync<{ journal: string | null }>('SELECT journal FROM sync_pending WHERE target=?', this.target);
    return staged?.journal ? JSON.parse(staged.journal) as SyncJournalState : this.repo.preference<SyncJournalState | null>(`syncJournal:${this.target}`, null);
  }
  async base() {
    const staged = await this.repo.db.getFirstAsync<{ expected: string }>('SELECT expected FROM sync_pending WHERE target=?', this.target);
    return staged ? JSON.parse(staged.expected) as SyncIndex : this.repo.preference<SyncIndex>(`syncBase:${this.target}`, {});
  }
  async fail(error: unknown) {
    await this.repo.db.runAsync("UPDATE sync_tasks SET state='error',error=?,updated_at=? WHERE target=? AND state='uploading'", String(error).slice(0, 1000), Date.now(), this.target);
  }
  async scan() {
    this.receipts = undefined;
    let result = new Map<string, Entity>();
    await this.repo.db.withExclusiveTransactionAsync(async tx => {
      result = await this.scanDatabase(tx);
      for (const item of result.values()) await tx.runAsync(`INSERT INTO sync_tasks VALUES(?,?,?,?,?,1,NULL,?) ON CONFLICT(target,entity_key) DO UPDATE SET hash=excluded.hash,revision=excluded.revision,state='uploading',attempts=sync_tasks.attempts+1,error=NULL,updated_at=excluded.updated_at`, this.target, item.key, item.hash, item.value.document?.revision ?? null, 'uploading', Date.now());
    });
    return result;
  }
  async applyPending() {
    if (this.editing()) return false;
    const pending = await this.repo.db.getFirstAsync<{ expected: string; entities: string; remote_index: string; journal: string | null }>('SELECT * FROM sync_pending WHERE target=?', this.target);
    if (!pending) return false;
    const current = await this.scan(), remote = new Map<string, Entity>((JSON.parse(pending.entities) as [string, SyncData][]).map(([key, value]) => [key, this.makeEntity(key, value)]));
    const index: SyncIndex = JSON.parse(pending.remote_index);
    const { merged } = await mergeSyncEntities(current, JSON.parse(pending.expected), index, async (key, hash) => {
      const item = remote.get(key); if (!item || item.hash !== hash) throw new Error('待应用内容校验失败，原始内容已保留'); return item;
    }, this);
    this.normalize(merged, current);
    return (await this.apply(current, merged, index, pending.journal ? JSON.parse(pending.journal) : undefined)) !== false;
  }
  private async scanDatabase(db: SQLiteDatabase) {
    const assets = await db.getAllAsync<Row>('SELECT * FROM assets');
    const aliases = new Map(assets.map(row => [String(row.id), String(row.hash)])), result = new Map<string, Entity>();
    let total = 0;
    const add = (item: Entity) => { total += item.bytes.length + (this.codec && item.key.startsWith('document/') ? [item.value.content,item.value.published,...item.value.revisions].reduce((sum, row) => sum + (row?.envelope?.length ?? 0) * 2, 0) : 0); if (total > 192 * 1024 * 1024) throw new Error('同步数据过大，请先保留本地备份并拆分历史后重试'); result.set(item.key, item); };
    for (const row of assets) add(this.makeEntity(`asset/${row.hash}`, { ...row, id: row.hash, relative_path: `assets/${row.hash}`, width: null, height: null, created_at: 0 }));
    for (const row of await db.getAllAsync<Row>('SELECT * FROM knowledge_bases')) add(this.makeEntity(`library/${row.id}`, { ...row, updated_at: 0 }));
    for (const row of await db.getAllAsync<Row>('SELECT * FROM directory_entries WHERE document_id IS NULL')) add(this.makeEntity(`group/${row.id}`, row));
    const aliasHash = await payloadHash(strToU8(stableJson([...aliases])));
    let after = '';
    for (;;) {
      const documents = await db.getAllAsync<Row>('SELECT * FROM documents WHERE id>? ORDER BY id LIMIT 64', after);
      if (!documents.length) break;
      const ids = JSON.stringify(documents.map(doc => doc.id));
      const [contents, published, historyStates, directories] = await Promise.all([
        db.getAllAsync<Row>('SELECT * FROM document_contents WHERE document_id IN (SELECT value FROM json_each(?))', ids),
        db.getAllAsync<Row>('SELECT * FROM published_documents WHERE document_id IN (SELECT value FROM json_each(?))', ids),
        db.getAllAsync<Row>('SELECT document_id,count(*) AS count,max(revision) AS latest,sum(length(envelope)) AS size FROM revisions WHERE document_id IN (SELECT value FROM json_each(?)) GROUP BY document_id', ids),
        db.getAllAsync<Row>('SELECT * FROM directory_entries WHERE document_id IN (SELECT value FROM json_each(?))', ids),
      ]);
      const content = new Map(contents.map(row => [row.document_id, row])), reading = new Map(published.map(row => [row.document_id, row])), directory = new Map(directories.map(row => [row.document_id, row]));
      const history = new Map(historyStates.map(row => [row.document_id,row]));
      for (const doc of documents) {
        const entry = directory.get(doc.id) ?? null;
        if (!content.has(doc.id) || (doc.presentation === 'memo' ? entry !== null || doc.knowledge_base_id !== null : !entry)) throw new Error('本地正文或目录缺失，请先修复数据');
        const key = `document/${doc.id}`;
        const fingerprint = await payloadHash(strToU8(stableJson([doc,content.get(doc.id),reading.get(doc.id) ?? null,entry,history.get(doc.id) ?? null,aliasHash])));
        const cached = await db.getFirstAsync<{ payload: string }>('SELECT payload FROM sync_entity_cache WHERE entity_key=? AND fingerprint=?',key,fingerprint);
        let value: SyncData, serialized: string | undefined;
        if (cached) value = JSON.parse(cached.payload);
        else {
          const revisions: Row[] = []; let afterRevision = 0;
          for (;;) {
            const page = await db.getAllAsync<Row>('SELECT * FROM revisions WHERE document_id=? AND revision>? ORDER BY revision LIMIT 64',doc.id,afterRevision);
            revisions.push(...page); if (page.length < 64) break; afterRevision = Number(page[page.length-1].revision);
          }
          value = mapEnvelopes({ document: doc, content: content.get(doc.id), published: reading.get(doc.id) ?? null, directory: entry, revisions }, aliases);
          serialized = stableJson(value);
          await db.runAsync('INSERT INTO sync_entity_cache VALUES(?,?,?) ON CONFLICT(entity_key) DO UPDATE SET fingerprint=excluded.fingerprint,payload=excluded.payload',key,fingerprint,serialized);
        }
        if (this.codec) add(this.codec.encode(key, value));
        else {
          const bytes = strToU8(serialized ?? stableJson(value));
          add({ key, value, bytes, hash: await payloadHash(bytes) });
        }
      }
      after = String(documents.at(-1)!.id);
    }
    return result;
  }
  private conflicts = new Map<string, string>();
  fork(item: Entity) {
    const [kind] = item.key.split('/'), value = clone(item.value), id = `conflict-${hashBytes(strToU8(`${item.key}:${item.hash}`)).slice(0, 32)}`;
    if (kind === 'document') {
      this.conflicts.set(id, item.value.document.id);
      value.document.id = id; value.document.title += '（冲突副本）'; value.document.search_text = normalizeSearch(`${value.document.title} ${documentTypes.get(JSON.parse(value.content.envelope))?.searchText(JSON.parse(value.content.envelope)) ?? value.document.search_text}`); value.document.deleted_at = null; value.document.delete_batch_id = null;
      value.content.document_id = id;
      if (value.directory) { value.directory.id = `entry-${id}`; value.directory.document_id = id; }
      for (const revision of value.revisions) revision.document_id = id;
      if (value.published) { value.published.document_id = id; value.published.title += '（冲突副本）'; }
    } else if (kind === 'library') { value.id = id; value.name += '（冲突副本）'; value.deleted_at = null; value.delete_batch_id = null; }
    else if (kind === 'group') { value.id = id; value.name += '（冲突副本）'; }
    else throw new Error('无法为此对象保留冲突副本');
    return this.makeEntity(`${kind}/${id}`, value);
  }
  normalize(entities: Map<string, Entity>, local?: ReadonlyMap<string, Entity>) {
    for (const item of entities.values()) validate(item);
    let fallbackId: string | undefined;
    const fallbackLibrary = () => {
      if (fallbackId) return fallbackId;
      // Keep the deleted inbox in the trash; only repair content that lost its library.
      const active = [...entities].filter(([key, item]) => key.startsWith('library/') && item.value.deleted_at === null).map(([key]) => key.slice(8));
      const existing = active.includes('inbox') ? 'inbox' : active.sort()[0];
      if (existing) return fallbackId = existing;
      const seed = [...entities.keys()].sort().join('\n');
      let id = `inbox-${hashBytes(strToU8(seed)).slice(0, 32)}`;
      while (entities.has(`library/${id}`)) id += '-1';
      entities.set(`library/${id}`, this.makeEntity(`library/${id}`, { id, name: '收件箱', description: '', cover: '#c98f5d', created_at: 0, updated_at: 0, deleted_at: null, delete_batch_id: null }));
      return fallbackId = id;
    };
    const groups = new Map<string, SyncData>();
    for (const [key, item] of entities) if (key.startsWith('group/')) groups.set(item.value.id, clone(item.value));
    for (const group of groups.values()) {
      if (!entities.has(`library/${group.knowledge_base_id}`)) { group.knowledge_base_id = fallbackLibrary(); group.parent_id = null; }
      const parent = groups.get(group.parent_id);
      if (group.parent_id && (!parent || parent.knowledge_base_id !== group.knowledge_base_id)) group.parent_id = null;
    }
    // Concurrent moves can form a cycle even though both source trees were valid.
    // Promote the lexically first member to root, consistently on every device.
    const finished = new Set<string>();
    for (const id of [...groups.keys()].sort()) {
      let current: string | null = id; const path: string[] = [], visiting = new Map<string, number>();
      while (current && groups.has(current) && !finished.has(current)) {
        const at = visiting.get(current);
        if (at !== undefined) { groups.get(path.slice(at).sort()[0])!.parent_id = null; break; }
        visiting.set(current, path.length); path.push(current); current = groups.get(current)!.parent_id;
      }
      for (const key of path) finished.add(key);
    }
    const directoryIds = new Set<string>();
    for (const [id, value] of groups) { directoryIds.add(id); entities.set(`group/${id}`, this.makeEntity(`group/${id}`, value)); }
    for (const [key, item] of entities) if (key.startsWith('document/')) {
      // Only metadata can change here. Never copy an entire revision history to repair a parent.
      const doc = { ...item.value.document };
      const directory = item.value.directory && { ...item.value.directory };
      const fromScan = local?.get(key) === item;
      if (doc.presentation === 'memo') {
        if (fromScan && doc.knowledge_base_id === null && directory === null) continue;
        doc.knowledge_base_id = null;
        entities.set(key, this.makeEntity(key, { ...item.value, document: doc, directory: null }));
        continue;
      }
      const library = entities.get(`library/${doc.knowledge_base_id}`);
      if (!library || (doc.deleted_at === null && library.value.deleted_at !== null)) doc.knowledge_base_id = fallbackLibrary();
      directory.knowledge_base_id = doc.knowledge_base_id;
      if (directory.parent_id && groups.get(directory.parent_id)?.knowledge_base_id !== doc.knowledge_base_id) directory.parent_id = null;
      if (directoryIds.has(directory.id)) throw new Error('远端目录标识重复'); directoryIds.add(directory.id);
      if (fromScan && doc.knowledge_base_id === item.value.document.knowledge_base_id &&
          directory.parent_id === item.value.directory.parent_id) continue;
      entities.set(key, this.makeEntity(key, { ...item.value, document: doc, directory }));
    }
  }
  async asset(hash: string) { if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('附件路径无效'); return this.files.read(`assets/${hash}`); }
  async stageAsset(hash: string, bytes: Uint8Array) {
    if (!/^[a-f0-9]{64}$/.test(hash) || await payloadHash(bytes) !== hash) throw new Error('附件校验失败');
    await this.files.writeAtomic(`assets/${hash}`, bytes);
  }
  async apply(expected: Map<string, Entity>, entities: Map<string, Entity>, index: SyncIndex, journal?: SyncJournalState) {
    let applied = false;
    const deferred = new Error('编辑已开始，远端内容留待应用');
    const baseline: SyncIndex = Object.fromEntries([...new Set([...Object.keys(index), ...expected.keys()])].map(key => [key, expected.get(key)?.hash ?? null]));
    // Stage durably before touching local content. A rollback or process exit
    // must leave the downloaded snapshot available without another download.
    await this.repo.db.withExclusiveTransactionAsync(async tx => {
      await tx.runAsync('INSERT INTO sync_pending VALUES(?,?,?,?,?,?) ON CONFLICT(target) DO UPDATE SET expected=excluded.expected,entities=excluded.entities,remote_index=excluded.remote_index,journal=excluded.journal,created_at=excluded.created_at', this.target, JSON.stringify(baseline), stableJson([...entities].map(([key,item]) => [key,item.value])), JSON.stringify(index), journal ? JSON.stringify(journal) : null, Date.now());
      await tx.runAsync("UPDATE sync_tasks SET state='pending_apply' WHERE target=? AND state='uploading'", this.target);
      for (const [copyId, originalId] of this.conflicts) await tx.runAsync('INSERT OR IGNORE INTO sync_conflicts VALUES(?,?,?,?,NULL)', copyId, originalId, copyId, Date.now());
    });
    try { await this.repo.db.withExclusiveTransactionAsync(async tx => {
      const current = await this.scanDatabase(tx);
      if (this.editing() || current.size !== expected.size || [...current].some(([key, value]) => expected.get(key)?.hash !== value.hash)) return;
      await tx.execAsync('PRAGMA defer_foreign_keys=ON');
      const upsert = async (table: string, row: Row, names: readonly string[], key: string) => {
        await tx.runAsync(`INSERT INTO ${table}(${names.join(',')}) VALUES(${names.map(() => '?').join(',')}) ON CONFLICT(${key}) DO UPDATE SET ${names.filter(name => name !== key).map(name => `${name}=excluded.${name}`).join(',')}`, ...names.map(name => row[name]));
      };
      const aliases = new Map<string, string>();
      const assets = new Map((await tx.getAllAsync<Row>('SELECT * FROM assets')).map(row => [String(row.hash), row]));
      // Remote manifests retain immutable objects for offline clients. Do not
      // reintroduce an unreferenced chunk into the local backup inventory.
      const referenced = new Set<string>();
      if (this.lazyAttachments) for (const [key,item] of entities) if (key.startsWith('document/')) {
        for (const row of [item.value.content,item.value.published,...item.value.revisions])
          for (const hash of row?.envelope?.match(/[a-f0-9]{64}/g) ?? []) referenced.add(hash);
      }
      for (const [key, item] of entities) if (key.startsWith('asset/')) {
        if (this.lazyAttachments && item.value.mime===partMime && !assets.has(item.value.hash) && !referenced.has(item.value.hash)) continue;
        const old = assets.get(item.value.hash), value = { ...item.value, id: old?.id ?? item.value.hash, width: old?.width ?? null, height: old?.height ?? null, created_at: old?.created_at ?? 0 };
        aliases.set(item.value.hash, String(value.id));
        if (current.get(key)?.hash !== item.hash) await upsert('assets', value, columns.asset, 'id');
      }
      const libraryUpdates = new Map<string, number>();
      for (const [key, item] of entities) if (key.startsWith('document/') && item.value.document.presentation === 'note') libraryUpdates.set(item.value.document.knowledge_base_id, Math.max(libraryUpdates.get(item.value.document.knowledge_base_id) ?? 0, item.value.document.updated_at));
      for (const [key, item] of entities) if (key.startsWith('library/') && current.get(key)?.hash !== item.hash) {
        const old = await tx.getFirstAsync<{ updated_at: number }>('SELECT updated_at FROM knowledge_bases WHERE id=?', item.value.id);
        await upsert('knowledge_bases', { ...item.value, updated_at: Math.max(old?.updated_at ?? 0, libraryUpdates.get(item.value.id) ?? 0, item.value.created_at) }, columns.library, 'id');
      }
      for (const [key, item] of entities) if (key.startsWith('group/') && current.get(key)?.hash !== item.hash) await upsert('directory_entries', item.value, columns.group, 'id');
      for (const [key, item] of entities) if (key.startsWith('document/') && current.get(key)?.hash !== item.hash) {
        const value = mapEnvelopes(clone(item.value), aliases), id = value.document.id;
        await tx.runAsync('DELETE FROM sync_entity_cache WHERE entity_key=?',key);
        await upsert('documents', value.document, columns.document, 'id');
        await upsert('document_contents', value.content, columns.content, 'document_id');
        if (value.directory) await upsert('directory_entries', value.directory, columns.group, 'id');
        else await tx.runAsync('DELETE FROM directory_entries WHERE document_id=?', id);
        await tx.runAsync('DELETE FROM published_documents WHERE document_id=?', id);
        if (value.published) await upsert('published_documents', value.published, columns.published, 'document_id');
        await tx.runAsync('DELETE FROM revisions WHERE document_id=?', id);
        for (const revision of value.revisions) await tx.runAsync('INSERT INTO revisions(document_id,revision,envelope,title,created_at) VALUES(?,?,?,?,?)', ...columns.revision.map(name => revision[name]));
        await tx.runAsync('DELETE FROM document_references WHERE source_document_id=?', id);
        const envelope: ContentEnvelope = JSON.parse(value.content.envelope);
        await indexBlocks(tx, id, 'draft', envelope);
        await tx.runAsync("DELETE FROM block_index WHERE document_id=? AND version='published'", id);
        await tx.runAsync("DELETE FROM block_index_state WHERE document_id=? AND version='published'", id);
        if (value.published) await indexBlocks(tx, id, 'published', JSON.parse(value.published.envelope));
        for (const ref of documentTypes.get(envelope)?.references(envelope) ?? []) await tx.runAsync('INSERT INTO document_references VALUES(?,?,?,?,?)', id, ref.sourceBlockId, ref.targetDocumentId, ref.targetBlockId, ref.kind);
      }
      for (const [id, updated] of libraryUpdates) await tx.runAsync('UPDATE knowledge_bases SET updated_at=max(updated_at,?) WHERE id=?', updated, id);
      for (const key of current.keys()) if (!entities.has(key)) {
        const [kind, id] = key.split('/');
        if (kind === 'document') {
          // Expo exclusive transactions use a fresh connection whose foreign_keys
          // pragma is off. Do not rely on ON DELETE CASCADE on that connection.
          for (const table of ['block_index','block_index_state','directory_entries', 'published_documents', 'document_contents', 'revisions', 'recent_views']) await tx.runAsync(`DELETE FROM ${table} WHERE document_id=?`, id);
          await tx.runAsync('DELETE FROM document_references WHERE source_document_id=?', id);
          await tx.runAsync('DELETE FROM view_states WHERE document_id IN (?,?)', id, `${id}::editor`);
          await tx.runAsync('DELETE FROM sync_entity_cache WHERE entity_key=?',key);
          await tx.runAsync('DELETE FROM documents WHERE id=?', id);
        }
        else if (kind === 'group') await tx.runAsync('DELETE FROM directory_entries WHERE id=? AND document_id IS NULL', id);
      }
      for (const key of current.keys()) if (key.startsWith('library/') && !entities.has(key)) await tx.runAsync('DELETE FROM knowledge_bases WHERE id=?', key.slice(8));
      const violations = await tx.getAllAsync('PRAGMA foreign_key_check'); if (violations.length) throw new Error('同步内容存在无效关联，已回滚本地修改');
      const prefix = `syncReceipt:${this.target}:`;
      await tx.runAsync('DELETE FROM preferences WHERE substr(key,1,?)=?', prefix.length, prefix);
      await tx.runAsync('INSERT INTO preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', `syncBase:${this.target}`, JSON.stringify(index));
      if (journal) await tx.runAsync('INSERT INTO preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', `syncJournal:${this.target}`, JSON.stringify(journal));
      await tx.runAsync('DELETE FROM sync_pending WHERE target=?', this.target);
      for (const [key, item] of entities) {
        await tx.runAsync(`INSERT INTO sync_tasks VALUES(?,?,?,?,?,0,NULL,?) ON CONFLICT(target,entity_key) DO UPDATE SET hash=excluded.hash,revision=excluded.revision,state=excluded.state,error=NULL,updated_at=excluded.updated_at`, this.target,key,item.hash,item.value.document?.revision ?? null,index[key] === item.hash ? 'synced' : 'queued',Date.now());
        if (key.startsWith('document/conflict-')) {
          const original = this.conflicts.get(item.value.document.id);
          // Conflict copies remain ordinary recoverable documents; do not auto-delete.
          if (original) await tx.runAsync('INSERT OR IGNORE INTO sync_conflicts VALUES(?,?,?,?,NULL)', item.value.document.id, original, item.value.document.id, Date.now());
        }
      }
      for (const [key, hash] of Object.entries(index)) if (hash === null && !entities.has(key)) await tx.runAsync("UPDATE sync_tasks SET state='synced',hash='',revision=NULL,error=NULL WHERE target=? AND entity_key=?",this.target,key);
      if (this.editing()) throw deferred;
      applied = true;
    }); } catch (error) { if (error !== deferred) throw error; }
    return applied;
  }
}
