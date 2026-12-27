import { indexBlocks } from './BlockIndex';
import { findBlock } from '../domain/blockAddress';
import type { InternalAddress, BlockEntry } from '../domain/knowledge';
import { isLibraryCover } from '../domain/libraryCover';
import type { SQLiteDatabase } from '../ports';
import { randomUUID } from '../ports';
import { retrySQLiteBusy } from './sqliteBusy';
import { serializeDatabaseWrites } from './databaseWrites';
import { canEdit, documentTypes, emptyContent, extractText, normalizeSearch, type ContentEnvelope, type ContentNode, type Document, type KnowledgeBase, type DirectoryEntry } from '../domain/document';

type Row = { id: string; knowledge_base_id: string | null; title: string; presentation: 'note' | 'memo'; revision: number;
  created_at: number; updated_at: number; deleted_at: number | null; delete_batch_id: string | null;
  pinned: number; tags: string; search_text: string; envelope: string };
const fromRow = (r: Row): Document => ({ id: r.id, knowledgeBaseId: r.knowledge_base_id,
  title: r.title, presentation: r.presentation, revision: r.revision, createdAt: r.created_at,
  updatedAt: r.updated_at, deletedAt: r.deleted_at, deleteBatchId: r.delete_batch_id,
  pinned: !!r.pinned, tags: JSON.parse(r.tags), searchText: r.search_text, content: JSON.parse(r.envelope) });
const SELECT = 'SELECT d.*, c.envelope FROM documents d JOIN document_contents c ON c.document_id=d.id';
// The library tree and drag/reorder operations share the same visible rows.
const DIRECTORY = `FROM directory_entries e
  LEFT JOIN documents d ON d.id=e.document_id AND d.knowledge_base_id=e.knowledge_base_id
  WHERE (e.document_id IS NULL OR (d.presentation='note' AND d.deleted_at IS NULL))`;
const SIBLINGS = `SELECT e.id ${DIRECTORY} AND e.knowledge_base_id=? AND e.parent_id IS ? ORDER BY e.position,e.id`;

// Count task nodes, including nested items, without interpreting text or embedded card data as tasks.
const OPEN_TASKS = `SELECT 1 FROM document_contents mc, json_tree(mc.envelope, '$.payload.content') node
  WHERE mc.document_id=d.id AND instr(mc.envelope, '"taskItem"')>0
    AND node.key='type' AND node.atom='taskItem'
    AND json_extract(mc.envelope,node.path || '.attrs.checked') IS NOT 1
    AND node.path NOT LIKE '%.attrs%'`;

export interface DocumentListOptions {
  memoRange?: readonly [number, number];
  pendingTasks?: boolean;
  pinnedFirst?: boolean;
  libraryId?: string; presentation?: 'note' | 'memo'; trash?: boolean; archived?: boolean; query?: string; queryMode?: 'textOrTags' | 'tags'; tag?: string; tags?: string[]; order?: 'recent' | 'created' | 'oldest' }
export type DocumentSummary = Omit<Document, 'content'>;
export type RecentBrowse = { kind: 'document'; id: string; title: string; presentation: 'note' | 'memo'; library: string; viewedAt: number } | { kind: 'library'; id: string; title: string; count: number; viewedAt: number };
export type NoteActivity = 'edited' | 'viewed' | 'pinned';
export interface NoteActivityItem { id: string; title: string; libraryId: string; time: number }
export interface DocumentCursor { scope: string; id: string; time: number; pinned: number }
export interface DocumentPage { items: Document[]; nextCursor?: DocumentCursor }
const summaryFromRow = (r: Omit<Row, 'envelope'>): DocumentSummary => ({ id: r.id, knowledgeBaseId: r.knowledge_base_id, title: r.title, presentation: r.presentation, revision: r.revision, createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, deleteBatchId: r.delete_batch_id, pinned: !!r.pinned, tags: JSON.parse(r.tags), searchText: r.search_text });

export class DocumentRepository {
  readonly db: SQLiteDatabase;
  constructor(db: SQLiteDatabase) { this.db = serializeDatabaseWrites(db); }

  async blocks(id: string, version: 'draft' | 'published' = 'draft'): Promise<BlockEntry[]> {
    let result: BlockEntry[] = [];
    await this.db.withExclusiveTransactionAsync(async tx => {
      const row = await tx.getFirstAsync<{ envelope: string }>(`SELECT envelope FROM ${version === 'draft' ? 'document_contents' : 'published_documents'} WHERE document_id=?`, id);
      if (!row) return;
      const state = await tx.getFirstAsync<{ envelope: string }>('SELECT envelope FROM block_index_state WHERE document_id=? AND version=?', id, version);
      if (state?.envelope !== row.envelope) await indexBlocks(tx, id, version, JSON.parse(row.envelope));
      result = await tx.getAllAsync<BlockEntry>('SELECT block_id AS blockId,type,text,level,position AS "order" FROM block_index WHERE document_id=? AND version=? ORDER BY position', id, version);
    });
    return result;
  }
  async reference(address: InternalAddress) {
    const doc = await this.get(address.documentId);
    if (!doc || doc.deletedAt !== null) return { title: '目标不可用', message: '文档未同步或已删除' };
    const published = await this.published(doc.id);
    if (!published) return { title: doc.title || '无标题笔记', message: '尚无发布版本' };
    if (address.blockId && !(await this.blocks(doc.id, 'published')).some(block => block.blockId === address.blockId)) return { title: published.title || '无标题笔记', message: '目标块不存在于发布版本中' };
    const node = address.blockId ? findBlock(published.content.payload, address.blockId) : published.content.payload;
    return node ? { title: published.title || '无标题笔记', node } : { title: published.title || '无标题笔记', message: '目标块不存在于发布版本中' };
  }
  async backlinks(id: string) {
    return this.db.getAllAsync<{ documentId: string; blockId: string | null; title: string }>(`SELECT DISTINCT d.id AS documentId,r.source_block_id AS blockId,d.title FROM document_references r JOIN documents d ON d.id=r.source_document_id WHERE r.target_document_id=? AND d.deleted_at IS NULL ORDER BY d.updated_at DESC LIMIT 100`, id);
  }
  async rebuildBlockIndexes() {
    let after = '';
    for (;;) {
      const rows = await this.db.getAllAsync<{ id: string }>('SELECT id FROM documents WHERE id>? ORDER BY id LIMIT 32', after);
      if (!rows.length) break;
      for (const row of rows) { await this.blocks(row.id); await this.blocks(row.id, 'published'); }
      after = rows[rows.length - 1].id;
    }
  }
  async syncOverview(target?: string) {
    target = target ?? await this.preference<string | undefined>('syncActiveTarget', undefined);
    const tasks = await this.db.getAllAsync<{ state: string; count: number }>(`SELECT state,count(*) AS count FROM sync_tasks ${target ? 'WHERE target=?' : ''} GROUP BY state`, ...(target ? [target] : []));
    const conflicts = await this.db.getAllAsync<{ id: string; documentId: string; copyId: string; title: string }>('SELECT c.id,c.document_id AS documentId,c.copy_id AS copyId,d.title FROM sync_conflicts c JOIN documents d ON d.id=c.document_id JOIN documents cp ON cp.id=c.copy_id WHERE c.resolved_at IS NULL AND d.deleted_at IS NULL AND cp.deleted_at IS NULL ORDER BY c.created_at DESC');
    return { tasks, conflicts };
  }
  async resolveConflict(id: string, choice: 'both' | 'original' | 'copy', expected?: { originalRevision: number; copyRevision: number }) {
    const conflict = await this.db.getFirstAsync<{ document_id: string; copy_id: string }>('SELECT * FROM sync_conflicts WHERE id=? AND resolved_at IS NULL', id);
    if (!conflict) throw new Error('冲突已处理或不存在');
    if (choice === 'copy') {
      const [original, copy] = await Promise.all([this.get(conflict.document_id),this.get(conflict.copy_id)]);
      if (!original || !copy || original.deletedAt !== null || copy.deletedAt !== null) throw new Error('内容已变化，请重新打开');
      if (expected && (original.revision !== expected.originalRevision || copy.revision !== expected.copyRevision)) throw new Error('比较期间内容已变化，请重新打开冲突比较');
      await this.save(original.id,original.revision,copy.title.replace(/（冲突副本）$/, ''),copy.content);
    }
    // All choices preserve both documents/history. Adoption changes the draft only.
    await this.db.runAsync('UPDATE sync_conflicts SET resolved_at=? WHERE id=?', Date.now(),id);
  }
  async libraries(includeDeleted = false): Promise<KnowledgeBase[]> {
    const rows = await this.db.getAllAsync<{ id: string; name: string; description: string; cover: string; created_at: number; updated_at: number; deleted_at: number | null; count: number }>(`
      SELECT k.*, (SELECT count(*) FROM documents d WHERE d.knowledge_base_id=k.id AND d.deleted_at IS NULL AND d.presentation='note') AS count
      FROM knowledge_bases k WHERE ${includeDeleted ? 'k.deleted_at IS NOT NULL' : 'k.deleted_at IS NULL'} ORDER BY k.updated_at DESC`);
    const [hidden, pinned] = await Promise.all([this.preference<{ libraries: string[]; documents: string[] }>('hiddenData', { libraries: [], documents: [] }), this.preference<Record<string, boolean>>('pinnedLibraries', {})]);
    return rows.filter(k => !hidden.libraries.includes(k.id)).map(r => ({ id: r.id, name: r.name, description: r.description, cover: r.cover, pinned: pinned[r.id] === true,
      createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at, count: r.count }));
  }
  async putLibrary(name: string, description = '', cover = '#69b1ff', id = randomUUID()) {
    if (!name.trim()) throw new Error('请输入知识库名称');
    if (!isLibraryCover(cover)) throw new Error('无效的知识库封面');
    const now = Date.now();
    await this.db.runAsync(`INSERT INTO knowledge_bases(id,name,description,cover,created_at,updated_at) VALUES(?,?,?,?,?,?)
      ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,cover=excluded.cover,updated_at=excluded.updated_at
      WHERE knowledge_bases.deleted_at IS NULL`, id, name.trim(), description, cover, now, now);
    return id;
  }
  async setLibraryPinned(id: string, pinned: boolean) {
    const result = await this.db.runAsync(`INSERT INTO preferences(key,value)
      SELECT 'pinnedLibraries',json_object(?,json(?)) WHERE EXISTS(SELECT 1 FROM knowledge_bases WHERE id=? AND deleted_at IS NULL)
      ON CONFLICT(key) DO UPDATE SET value=json_patch(preferences.value,excluded.value)`, id, JSON.stringify(pinned ? true : null), id);
    if (!result.changes) throw new Error('知识库不存在或已移入回收站');
  }
  async updateLibraryCover(id: string, cover: string) {
    if (!isLibraryCover(cover)) throw new Error('无效的知识库封面');
    const result = await this.db.runAsync('UPDATE knowledge_bases SET cover=?,updated_at=? WHERE id=? AND deleted_at IS NULL', cover, Date.now(), id);
    if (!result.changes) throw new Error('知识库不存在或已移入回收站');
  }
  private async filter(options: DocumentListOptions) {
    const where = [options.trash ? 'd.deleted_at IS NOT NULL' : 'd.deleted_at IS NULL'];
    const args: (string | number)[] = [];
    if (options.libraryId) { where.push('d.knowledge_base_id=?'); args.push(options.libraryId); }
    if (options.presentation) { where.push('d.presentation=?'); args.push(options.presentation); }
    if (options.presentation === 'memo') {
      if (options.memoRange) {
        where.push('d.updated_at>=? AND d.updated_at<?');
        args.push(...options.memoRange);
      }
      if (options.pendingTasks) where.push(`EXISTS (${OPEN_TASKS})`);
      where.push(`${options.archived ? '' : 'NOT '}EXISTS (SELECT 1 FROM preferences p,json_each(p.value) a WHERE p.key='memoArchives' AND a.key=d.id AND a.value=1)`);
    }
    const tagMatch = 'EXISTS (SELECT 1 FROM json_each(d.tags) WHERE instr(lower(value),?)>0)';
    if (options.queryMode === 'tags') {
      where.push(tagMatch);
      args.push(normalizeSearch(options.query ?? ''));
    } else if (options.query?.trim()) {
      const query = normalizeSearch(options.query);
      if (options.presentation === 'memo' || options.queryMode === 'textOrTags') {
        where.push(`(instr(d.search_text,?)>0 OR ${tagMatch})`);
        args.push(query, query);
      } else { where.push('instr(d.search_text,?)>0'); args.push(query); }
    }
    const tags = options.tags?.length ? options.tags : options.tag ? [options.tag] : [];
    if (tags.length) { where.push('EXISTS (SELECT 1 FROM json_each(d.tags) WHERE value IN (SELECT value FROM json_each(?)))'); args.push(JSON.stringify(tags)); }
    const hidden = await this.preference<{ documents: string[] }>('hiddenData', { documents: [] });
    if (hidden.documents.length) { where.push('d.id NOT IN (SELECT value FROM json_each(?))'); args.push(JSON.stringify(hidden.documents)); }
    return { where, args };
  }
  private ordering(options: DocumentListOptions) {
    const time = options.order === 'created' ? 'created_at' : 'updated_at';
    const pinned = options.pinnedFirst || (options.order !== 'recent' && options.order !== 'oldest');
    const direction = options.order === 'oldest' ? 'ASC' : 'DESC';
    return { time, pinned, direction, sql: `${pinned ? 'd.pinned DESC,' : ''}d.${time} ${direction},d.id ${direction}` };
  }
  async list(options: DocumentListOptions & { limit?: number; libraryIds?: string[] } = {}): Promise<Document[]> {
    const { where, args } = await this.filter(options);
    if (options.libraryIds) {
      where.push('d.knowledge_base_id IN (SELECT value FROM json_each(?))');
      args.push(JSON.stringify(options.libraryIds));
    }
    const rows = await this.db.getAllAsync<Row>(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY ${this.ordering(options).sql} LIMIT ?`, ...args, options.limit ?? -1);
    return rows.map(fromRow);
  }
  async count(options: DocumentListOptions = {}) {
    const { where, args } = await this.filter(options);
    return (await this.db.getFirstAsync<{ count: number }>(`SELECT count(*) AS count FROM documents d WHERE ${where.join(' AND ')}`, ...args))?.count ?? 0;
  }
  async ids(options: DocumentListOptions = {}) {
    const { where, args } = await this.filter(options);
    return (await this.db.getAllAsync<{ id: string }>(`SELECT d.id FROM documents d WHERE ${where.join(' AND ')} ORDER BY ${this.ordering(options).sql}`, ...args)).map(row => row.id);
  }
  async summaries(options: DocumentListOptions & { limit?: number } = {}): Promise<DocumentSummary[]> {
    const { where, args } = await this.filter(options);
    return (await this.db.getAllAsync<Omit<Row, 'envelope'>>(`SELECT d.* FROM documents d WHERE ${where.join(' AND ')} ORDER BY ${this.ordering(options).sql} LIMIT ?`, ...args, options.limit ?? -1)).map(summaryFromRow);
  }
  async page(options: DocumentListOptions = {}, cursor?: DocumentCursor, pageSize = 64): Promise<DocumentPage> {
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 256) throw new Error('分页大小无效');
    const { where, args } = await this.filter(options), order = this.ordering(options);
    const scope = JSON.stringify([options.libraryId, options.presentation, !!options.trash, !!options.archived, normalizeSearch(options.query ?? ''), options.queryMode, options.tags ?? (options.tag ? [options.tag] : []), options.order, options.memoRange, !!options.pendingTasks, !!options.pinnedFirst]);
    if (cursor) {
      if (cursor.scope !== scope || !Number.isFinite(cursor.time) || ![0, 1].includes(cursor.pinned) || typeof cursor.id !== 'string') throw new Error('分页位置无效，请刷新列表');
      if (order.pinned && order.direction === 'DESC') {
        where.push(`(d.pinned,d.${order.time},d.id)<(?,?,?)`);
        args.push(cursor.pinned, cursor.time, cursor.id);
      } else if (order.pinned) {
        where.push(`(d.pinned<? OR (d.pinned=? AND (d.${order.time},d.id)>(?,?)))`);
        args.push(cursor.pinned, cursor.pinned, cursor.time, cursor.id);
      }
      else { where.push(`(d.${order.time},d.id)${order.direction === 'ASC' ? '>' : '<'}(?,?)`); args.push(cursor.time, cursor.id); }
    }
    const rows = await this.db.getAllAsync<Row>(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY ${order.sql} LIMIT ?`, ...args, pageSize + 1);
    const items = rows.slice(0, pageSize).map(fromRow), last = rows[Math.min(rows.length, pageSize) - 1];
    return { items, nextCursor: rows.length > pageSize && last ? { scope, id: last.id, time: order.time === 'created_at' ? last.created_at : last.updated_at, pinned: last.pinned } : undefined };
  }
  async *iterate(options: DocumentListOptions = {}) {
    let cursor: DocumentCursor | undefined;
    do { const page = await this.page(options, cursor); for (const item of page.items) yield item; cursor = page.nextCursor; } while (cursor);
  }
  async wordCount(options: DocumentListOptions = {}) {
    let count = 0;
    for await (const doc of this.iterate(options)) count += extractText(doc.content.payload).replace(/\s/g, '').length;
    return count;
  }
  async activity() {
    const { where, args } = await this.filter({});
    const hidden = await this.preference<{ since?: number }>('hiddenData', {});
    return this.db.getAllAsync<{ created_at: number }>(`SELECT r.created_at FROM revisions r JOIN documents d ON d.id=r.document_id WHERE ${where.join(' AND ')} AND r.created_at>=?`, ...args, hidden.since ?? 0);
  }
  async pendingMemoTaskCount() {
    const { where, args } = await this.filter({ presentation: 'memo' });
    const row = await this.db.getFirstAsync<{ total: number }>(
      `SELECT total((SELECT count(*) FROM (${OPEN_TASKS}))) AS total FROM documents d WHERE ${where.join(' AND ')}`, ...args);
    return row?.total ?? 0;
  }
  async memoTimes(options: DocumentListOptions) {
    const { where, args } = await this.filter({ ...options, presentation: 'memo' });
    const rows = await this.db.getAllAsync<{ updated_at: number }>(
      `SELECT d.updated_at FROM documents d WHERE ${where.join(' AND ')}`, ...args);
    return rows.map(row => row.updated_at);
  }
  async memoTags(archived = false, pendingTasks = false) {
    return this.documentTags('memo', archived, pendingTasks);
  }
  async documentTags(presentation: 'note' | 'memo', archived = false, pendingTasks = false) {
    const { where, args } = await this.filter({ presentation, archived, pendingTasks });
    return this.db.getAllAsync<{ tag: string; count: number }>(`SELECT t.value AS tag,count(DISTINCT d.id) AS count FROM documents d,json_each(d.tags) t WHERE ${where.join(' AND ')} GROUP BY t.value ORDER BY count DESC,t.value COLLATE NOCASE ASC`, ...args);
  }
  async published(id: string): Promise<{ title: string; content: ContentEnvelope; updatedAt: number; revision: number } | null> {
    const row = await this.db.getFirstAsync<{ title: string; envelope: string; updated_at: number; revision: number }>('SELECT * FROM published_documents WHERE document_id=?', id);
    return row ? { title: row.title, content: JSON.parse(row.envelope), updatedAt: row.updated_at, revision: row.revision } : null;
  }
  async publish(id: string, expectedRevision: number) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const row = await tx.getFirstAsync<{ title: string; envelope: string; revision: number; updated_at: number }>('SELECT d.title,d.revision,d.updated_at,c.envelope FROM documents d JOIN document_contents c ON c.document_id=d.id WHERE d.id=? AND d.revision=? AND d.deleted_at IS NULL', id, expectedRevision);
      if (!row) throw new Error('笔记已变化，请保存最新草稿后重试');
      await tx.runAsync('INSERT INTO published_documents VALUES(?,?,?,?,?) ON CONFLICT(document_id) DO UPDATE SET revision=excluded.revision,title=excluded.title,envelope=excluded.envelope,updated_at=excluded.updated_at', id, row.revision, row.title, row.envelope, row.updated_at);
      await indexBlocks(tx, id, 'published', JSON.parse(row.envelope));
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,revision,operation,created_at) VALUES(?,?,?,?,?)', 'document', id, row.revision, 'publish', Date.now());
    });
  }
  async hideExistingData(hidden: boolean) {
    if (hidden) {
      if (await this.preference('hiddenData', null)) return;
      const [documents, libraries, history] = await Promise.all([this.db.getAllAsync<{ id: string }>('SELECT id FROM documents'), this.db.getAllAsync<{ id: string }>('SELECT id FROM knowledge_bases'), this.db.getAllAsync<{ query: string; searched_at: number }>('SELECT * FROM search_history')]);
      await this.setPreference('hiddenData', { documents: documents.map(d => d.id), libraries: libraries.map(k => k.id), history, since: Date.now() });
    } else {
      const hiddenData = await this.preference<{ history?: { query: string; searched_at: number }[] } | null>('hiddenData', null);
      await this.db.withExclusiveTransactionAsync(async tx => {
        for (const row of hiddenData?.history ?? []) await tx.runAsync('INSERT OR IGNORE INTO search_history VALUES(?,?)', row.query, row.searched_at);
        await tx.runAsync('DELETE FROM preferences WHERE key=?', 'hiddenData');
      });
    }
  }
  async get(id: string) {
    const row = await this.db.getFirstAsync<Row>(`${SELECT} WHERE d.id=?`, id);
    return row ? fromRow(row) : null;
  }
  // Enforce external access before loading the envelope, including archived memos.
  async getVisible(id: string, presentation: 'note' | 'memo', libraryIds: string[] | null) {
    const row = await this.db.getFirstAsync<Row>(`${SELECT}
      WHERE d.id=? AND d.presentation=? AND d.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM preferences p, json_each(p.value,'$.documents') h
        WHERE p.key='hiddenData' AND h.value=d.id)
      AND (d.presentation='memo' OR EXISTS (
        SELECT 1 FROM knowledge_bases k WHERE k.id=d.knowledge_base_id AND k.deleted_at IS NULL
        AND (? IS NULL OR k.id IN (SELECT value FROM json_each(?)))
        AND NOT EXISTS (SELECT 1 FROM preferences p, json_each(p.value,'$.libraries') h
          WHERE p.key='hiddenData' AND h.value=k.id)
      ))`, id, presentation, libraryIds === null ? null : 1, JSON.stringify(libraryIds));
    return row ? fromRow(row) : null;
  }
  private async noteLibrary(tx: SQLiteDatabase, libraryId = 'inbox') {
    if (await tx.getFirstAsync('SELECT id FROM knowledge_bases WHERE id=? AND deleted_at IS NULL', libraryId)) return libraryId;
    if (libraryId !== 'inbox') throw new Error('知识库不存在或已删除');
    const fallback = await tx.getFirstAsync<{ id: string }>('SELECT id FROM knowledge_bases WHERE deleted_at IS NULL ORDER BY updated_at DESC,id LIMIT 1');
    if (fallback) return fallback.id;
    const id = randomUUID(), now = Date.now();
    await tx.runAsync('INSERT INTO knowledge_bases(id,name,created_at,updated_at) VALUES(?,?,?,?)', id, '收件箱', now, now);
    return id;
  }
  async create(presentation: 'note' | 'memo' = 'note', libraryId?: string | null, title = '', content = emptyContent, id: string = randomUUID()) {
    const now = Date.now();
    if (canEdit(content)) {
      const seen = new Set<string>();
      const assign = (node: ContentNode): ContentNode => {
        if (node.type === 'doc' || node.type === 'text') return { ...node, ...(node.content ? { content: node.content.map(assign) } : {}) };
        let blockId = typeof node.attrs?.id === 'string' ? node.attrs.id : randomUUID();
        if (seen.has(blockId)) blockId = randomUUID();
        seen.add(blockId);
        return { ...node, attrs: { ...node.attrs, id: blockId }, ...(node.content ? { content: node.content.map(assign) } : {}) };
      };
      content = { ...content, payload: assign(content.payload) };
    }
    await this.db.withExclusiveTransactionAsync(async tx => {
      const owner = presentation === 'note' ? await this.noteLibrary(tx, libraryId ?? 'inbox') : null;
      await tx.runAsync(`INSERT INTO documents(id,knowledge_base_id,title,type,presentation,revision,created_at,updated_at,search_text) VALUES(?,?,?,?,?,1,?,?,?)`,
        id, owner, title, content.type, presentation, now, now, this.search(title, content));
      await tx.runAsync('INSERT INTO document_contents VALUES(?,?,1,?)', id, content.schemaVersion, JSON.stringify(content));
      if (owner) await tx.runAsync('INSERT INTO directory_entries(id,knowledge_base_id,document_id,position) VALUES(?,?,?,?)', randomUUID(), owner, id, now);
      await this.index(tx, id, content);
      await this.revision(tx, id, 1, title, content);
      if (owner) await tx.runAsync('UPDATE knowledge_bases SET updated_at=? WHERE id=?', now, owner);
    });
    return id;
  }
  async save(id: string, expectedRevision: number, title: string, content: ContentEnvelope) {
    const type = documentTypes.get(content);
    if (!type?.validate(content)) throw new Error('当前版本无法编辑此内容，原始数据已保留');
    const revision = expectedRevision + 1, now = Date.now();
    await this.db.withExclusiveTransactionAsync(async tx => {
      const result = await tx.runAsync(`UPDATE documents SET title=?,type=?,revision=?,updated_at=?,search_text=?
        WHERE id=? AND revision=? AND deleted_at IS NULL`, title, content.type, revision, now, this.search(title, content), id, expectedRevision);
      if (!result.changes) throw new Error('文档已发生变化，当前内容仍保留在编辑器中');
      await tx.runAsync('UPDATE document_contents SET schema_version=?,revision=?,envelope=? WHERE document_id=?', content.schemaVersion, revision, JSON.stringify(content), id);
      await this.index(tx, id, content);
      await this.revision(tx, id, revision, title, content);
      await tx.runAsync("UPDATE knowledge_bases SET updated_at=? WHERE id=(SELECT knowledge_base_id FROM documents WHERE id=? AND presentation='note')", now, id);
    });
    return revision;
  }
  private search(title: string, content: ContentEnvelope) {
    return normalizeSearch(`${title} ${documentTypes.get(content)?.searchText(content) ?? ''}`);
  }
  private async index(tx: SQLiteDatabase, id: string, content: ContentEnvelope) {
    await indexBlocks(tx, id, 'draft', content);
    await tx.runAsync('DELETE FROM document_references WHERE source_document_id=?', id);
    for (const ref of documentTypes.get(content)?.references(content) ?? []) {
      await tx.runAsync('INSERT INTO document_references VALUES(?,?,?,?,?)', id, ref.sourceBlockId, ref.targetDocumentId, ref.targetBlockId, ref.kind);
    }
  }
  private async revision(tx: SQLiteDatabase, id: string, revision: number, title: string, content: ContentEnvelope) {
    await tx.runAsync('INSERT INTO revisions VALUES(?,?,?,?,?)', id, revision, JSON.stringify(content), title, Date.now());
    await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,revision,operation,created_at) VALUES(?,?,?,?,?)', 'document', id, revision, 'save', Date.now());
  }
  async metadata(id: string, values: { pinned?: boolean; tags?: string[]; presentation?: 'note' | 'memo' }) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      if (values.pinned !== undefined) await tx.runAsync('UPDATE documents SET pinned=? WHERE id=? AND deleted_at IS NULL', Number(values.pinned), id);
      if (values.tags !== undefined) await tx.runAsync('UPDATE documents SET tags=? WHERE id=? AND deleted_at IS NULL', JSON.stringify([...new Set(values.tags.map(t => t.trim()).filter(Boolean))]), id);
      if (values.presentation) {
        const doc = await tx.getFirstAsync<{ presentation: string }>('SELECT presentation FROM documents WHERE id=? AND deleted_at IS NULL', id);
        if (!doc) throw new Error('文档不存在');
        if (doc.presentation !== values.presentation) {
          const owner = values.presentation === 'note' ? await this.noteLibrary(tx) : null;
          await tx.runAsync('UPDATE documents SET presentation=?,knowledge_base_id=? WHERE id=?', values.presentation, owner, id);
          if (owner) {
            await tx.runAsync('INSERT INTO directory_entries(id,knowledge_base_id,document_id,position) VALUES(?,?,?,?)', randomUUID(), owner, id, Date.now());
            await tx.runAsync('UPDATE knowledge_bases SET updated_at=? WHERE id=?', Date.now(), owner);
          } else await tx.runAsync('DELETE FROM directory_entries WHERE document_id=?', id);
        }
      }
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'document', id, 'metadata', Date.now());
    });
  }
  async archiveMemos(ids: string[], archived: boolean) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const patch: Record<string, boolean | null> = {};
      for (const id of new Set(ids)) {
        const doc = await tx.getFirstAsync<{ id: string }>("SELECT id FROM documents WHERE id=? AND presentation='memo' AND deleted_at IS NULL", id);
        if (!doc) throw new Error('小记不存在或已删除');
        patch[id] = archived ? true : null;
      }
      await tx.runAsync("INSERT INTO preferences(key,value) VALUES('memoArchives',?) ON CONFLICT(key) DO UPDATE SET value=json_patch(preferences.value,excluded.value)", JSON.stringify(patch));
    });
  }
  async trashDocument(id: string) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      await tx.runAsync('UPDATE documents SET deleted_at=?,delete_batch_id=? WHERE id=? AND deleted_at IS NULL', Date.now(), randomUUID(), id);
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'document', id, 'delete', Date.now());
    });
  }
  async trashLibrary(id: string) {
    const batch = randomUUID(), now = Date.now();
    await this.db.withExclusiveTransactionAsync(async tx => {
      const result = await tx.runAsync('UPDATE knowledge_bases SET deleted_at=?,delete_batch_id=? WHERE id=? AND deleted_at IS NULL', now, batch, id);
      if (!result.changes) throw new Error('知识库不存在或已移入回收站');
      await tx.runAsync('UPDATE documents SET deleted_at=?,delete_batch_id=? WHERE knowledge_base_id=? AND deleted_at IS NULL', now, batch, id);
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'knowledgeBase', id, 'delete', now);
    });
  }
  async restoreDocument(id: string) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const row = await tx.getFirstAsync<{ knowledge_base_id: string | null }>('SELECT knowledge_base_id FROM documents WHERE id=?', id);
      if (!row) throw new Error('文档已永久删除，无法恢复');
      if (row.knowledge_base_id !== null && !await tx.getFirstAsync('SELECT id FROM knowledge_bases WHERE id=? AND deleted_at IS NULL', row.knowledge_base_id)) throw new Error('请先恢复所属知识库');
      await tx.runAsync('UPDATE documents SET deleted_at=NULL,delete_batch_id=NULL WHERE id=?', id);
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'document', id, 'restore', Date.now());
    });
  }
  async restoreLibrary(id: string) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const row = await tx.getFirstAsync<{ delete_batch_id: string }>('SELECT delete_batch_id FROM knowledge_bases WHERE id=? AND deleted_at IS NOT NULL', id);
      if (!row) return;
      await tx.runAsync('UPDATE knowledge_bases SET deleted_at=NULL,delete_batch_id=NULL WHERE id=?', id);
      await tx.runAsync('UPDATE documents SET deleted_at=NULL,delete_batch_id=NULL WHERE knowledge_base_id=? AND delete_batch_id=?', id, row.delete_batch_id);
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'knowledgeBase', id, 'restore', Date.now());
    });
  }
  async permanentlyDelete(id: string) {
    await this.db.withExclusiveTransactionAsync(tx => this.purgeDocument(tx, id));
  }
  private async purgeDocument(tx: SQLiteDatabase, id: string) {
    await tx.runAsync('DELETE FROM block_index WHERE document_id=?', id);
    await tx.runAsync('DELETE FROM block_index_state WHERE document_id=?', id);
    const document = await tx.getFirstAsync('SELECT id FROM documents WHERE id=? AND deleted_at IS NOT NULL', id);
    if (!document) throw new Error('只能永久删除回收站中的文档');
    // Exclusive transactions use a separate SQLite connection; explicitly remove dependents.
    await tx.runAsync('DELETE FROM directory_entries WHERE document_id=?', id);
    await tx.runAsync('DELETE FROM published_documents WHERE document_id=?', id);
    await tx.runAsync('DELETE FROM document_contents WHERE document_id=?', id);
    await tx.runAsync('DELETE FROM revisions WHERE document_id=?', id);
    await tx.runAsync('DELETE FROM document_references WHERE source_document_id=?', id);
    await tx.runAsync('DELETE FROM recent_views WHERE document_id=?', id);
    await tx.runAsync('DELETE FROM view_states WHERE document_id IN (?,?)', id, `${id}::editor`);
    await tx.runAsync('DELETE FROM documents WHERE id=? AND deleted_at IS NOT NULL', id);
    await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'document', id, 'purge', Date.now());
  }
  async emptyTrash(documentIds: string[], libraryIds: string[]) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      await tx.execAsync('PRAGMA defer_foreign_keys=ON');
      const ids = new Set(documentIds);
      for (const libraryId of libraryIds) {
        if (!await tx.getFirstAsync('SELECT id FROM knowledge_bases WHERE id=? AND deleted_at IS NOT NULL', libraryId)) throw new Error('只能清除回收站中的知识库');
        const documents = await tx.getAllAsync<{ id: string }>('SELECT id FROM documents WHERE knowledge_base_id=?', libraryId);
        documents.forEach(d => ids.add(d.id));
      }
      for (const id of ids) await this.purgeDocument(tx, id);
      for (const libraryId of libraryIds) {
        await tx.runAsync('DELETE FROM directory_entries WHERE knowledge_base_id=?', libraryId);
        await tx.runAsync('DELETE FROM knowledge_bases WHERE id=? AND deleted_at IS NOT NULL', libraryId);
        await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'knowledgeBase', libraryId, 'purge', Date.now());
      }
    });
  }
  async rebuildReferences() {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const rows = await tx.getAllAsync<{ document_id: string; envelope: string }>('SELECT document_id,envelope FROM document_contents');
      for (const row of rows) {
        const content: ContentEnvelope = JSON.parse(row.envelope);
        if (documentTypes.get(content)) await this.index(tx, row.document_id, content);
      }
    });
  }
  async directory(libraryId: string): Promise<DirectoryEntry[]> {
    const [rows, pinnedNodes] = await Promise.all([
      this.db.getAllAsync<{ id: string; knowledge_base_id: string; parent_id: string | null; document_id: string | null; name: string; position: number; pinned: number }>(
        `SELECT e.id,e.knowledge_base_id,e.parent_id,e.document_id,COALESCE(d.title,e.name) AS name,e.position,d.pinned
         ${DIRECTORY} AND e.knowledge_base_id=? ORDER BY e.position,e.id`, libraryId),
      this.preference<Record<string, boolean>>('pinnedDirectoryEntries', {}),
    ]);
    return rows
      .map(r => ({ id: r.id, knowledgeBaseId: r.knowledge_base_id, parentId: r.parent_id, documentId: r.document_id, name: r.name, position: r.position, pinned: r.document_id ? !!r.pinned : pinnedNodes[r.id] === true }))
      .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || a.position - b.position || a.id.localeCompare(b.id));
  }
  async setDirectoryEntryPinned(entryId: string, pinned: boolean) {
    const entry = await this.db.getFirstAsync<{ id: string; document_id: string | null }>(`SELECT e.id,e.document_id ${DIRECTORY} AND e.id=?`, entryId);
    if (!entry) throw new Error('目录项不存在');
    if (entry.document_id) {
      await this.metadata(entry.document_id, { pinned });
      return;
    }
    await this.db.runAsync(`INSERT INTO preferences(key,value) VALUES('pinnedDirectoryEntries',json_object(?,json(?)))
      ON CONFLICT(key) DO UPDATE SET value=json_patch(preferences.value,excluded.value)`, entryId, JSON.stringify(pinned ? true : null));
  }
  async createGroup(libraryId: string, name: string, parentId: string | null = null) {
    if (!name.trim()) throw new Error('请输入分组名称');
    const id = randomUUID();
    await this.db.withExclusiveTransactionAsync(async tx => {
      if (!await tx.getFirstAsync('SELECT id FROM knowledge_bases WHERE id=? AND deleted_at IS NULL', libraryId)) throw new Error('知识库不可用');
      if (parentId && !await tx.getFirstAsync('SELECT id FROM directory_entries WHERE id=? AND knowledge_base_id=? AND document_id IS NULL', parentId, libraryId)) throw new Error('父节点不存在');
      await tx.runAsync('INSERT INTO directory_entries VALUES(?,?,?,?,?,?)', id, libraryId, parentId, null, name.trim(), Date.now());
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'directory', id, 'create', Date.now());
    });
    return id;
  }
  async renameGroup(id: string, name: string) {
    if (!name.trim()) throw new Error('请输入分组名称');
    await this.db.runAsync('UPDATE directory_entries SET name=? WHERE id=? AND document_id IS NULL', name.trim(), id);
  }
  async removeGroup(id: string) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const group = await tx.getFirstAsync<{ parent_id: string | null }>('SELECT parent_id FROM directory_entries WHERE id=? AND document_id IS NULL', id);
      if (!group) return;
      await tx.runAsync('UPDATE directory_entries SET parent_id=? WHERE parent_id=?', group.parent_id, id);
      await tx.runAsync('DELETE FROM directory_entries WHERE id=?', id);
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'directory', id, 'delete', Date.now());
    });
  }
  async selectedSync(): Promise<'s3' | 'webdav' | null> {
    const selected = await this.preference<string | null>('selectedSync', null);
    if (selected === 's3' || selected === 'webdav') return selected;
    const active = await this.preference<string | null>('activeSync', null);
    if (active === 's3' || active === 'webdav') return active;
    if (await this.preference('syncConfiguration:s3', null)) return 's3';
    if (await this.preference('syncConfiguration:webdav', null)) return 'webdav';
    return null;
  }
  async selectSyncConfiguration(kind: 's3' | 'webdav', configuration: { autoSync: boolean }) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const put = (key: string, value: unknown) => tx.runAsync('INSERT INTO preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
      const other = kind === 's3' ? 'webdav' : 's3';
      const previous = await tx.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key=?', `syncConfiguration:${other}`);
      if (previous) await put(`syncConfiguration:${other}`, { ...JSON.parse(previous.value), autoSync: false });
      await put(`syncConfiguration:${kind}`, configuration);
      await put('selectedSync', kind);
      await put('activeSync', configuration.autoSync ? kind : null);
    });
  }
  async moveDirectoryEntry(id: string, targetId: string, before: boolean, expectedSiblings?: string[], inside = false) {
    if (id === targetId) { if (inside) throw new Error('不能移入自身或子节点'); return; }
    await this.db.withExclusiveTransactionAsync(async tx => {
      const visible = `SELECT e.* ${DIRECTORY} AND EXISTS (SELECT 1 FROM knowledge_bases k WHERE k.id=e.knowledge_base_id AND k.deleted_at IS NULL)`;
      type Entry = { id: string; knowledge_base_id: string; parent_id: string | null; document_id: string | null };
      const source = await tx.getFirstAsync<Entry>(`${visible} AND e.id=?`, id);
      const target = await tx.getFirstAsync<Entry>(`${visible} AND e.id=?`, targetId);
      if (!source || !target) throw new Error('目录已变化，请重试');
      if (source.knowledge_base_id !== target.knowledge_base_id) throw new Error('只能在同一知识库内拖动');
      if (inside && target.document_id) throw new Error('笔记不能作为父节点');
      const destination = inside ? target.id : target.parent_id;
      const ancestors = await tx.getAllAsync<Entry>('SELECT * FROM directory_entries WHERE knowledge_base_id=?', source.knowledge_base_id);
      const parents = new Map(ancestors.map(row => [row.id, row.parent_id]));
      const seen = new Set<string>(); let parent = destination;
      while (parent) { if (parent === id) throw new Error('不能移入自身或子节点'); if (seen.has(parent) || !parents.has(parent)) throw new Error('目录层级无效'); seen.add(parent); parent = parents.get(parent)!; }
      if (expectedSiblings) {
        const shown = await tx.getAllAsync<{ id: string }>(SIBLINGS, source.knowledge_base_id, source.parent_id);
        if (JSON.stringify(shown.map(row => row.id)) !== JSON.stringify(expectedSiblings)) throw new Error('目录已变化，请重试');
      }
      const siblings = await tx.getAllAsync<{ id: string }>(SIBLINGS, source.knowledge_base_id, destination);
      const reordered = siblings.filter(row => row.id !== id), index = inside ? 0 : reordered.findIndex(row => row.id === targetId);
      if (index < 0) throw new Error('目录已变化，请重试');
      reordered.splice(index + (inside || before ? 0 : 1), 0, { id });
      if (source.parent_id === destination && reordered.every((row, i) => row.id === siblings[i].id)) return;
      await tx.runAsync('UPDATE directory_entries SET parent_id=? WHERE id=?', destination, id);
      for (const [position, row] of reordered.entries()) await tx.runAsync('UPDATE directory_entries SET position=? WHERE id=?', position, row.id);
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'directory', id, 'reorder', Date.now());
    });
  }
  async reorderEntry(id: string, direction: -1 | 1) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const entry = await tx.getFirstAsync<{ knowledge_base_id: string; parent_id: string | null }>('SELECT knowledge_base_id,parent_id FROM directory_entries WHERE id=?', id);
      if (!entry) return;
      const siblings = await tx.getAllAsync<{ id: string }>(SIBLINGS, entry.knowledge_base_id, entry.parent_id);
      const index = siblings.findIndex(e => e.id === id), next = index + direction;
      if (index < 0 || next < 0 || next >= siblings.length) return;
      [siblings[index], siblings[next]] = [siblings[next], siblings[index]];
      for (const [position, sibling] of siblings.entries()) await tx.runAsync('UPDATE directory_entries SET position=? WHERE id=?', position, sibling.id);
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'directory', id, 'reorder', Date.now());
    });
  }
  async viewState(id: string, mode: 'reader' | 'editor' = 'reader'): Promise<{ scrollTop?: number; from?: number; to?: number }> {
    const row = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM view_states WHERE document_id=?', mode === 'editor' ? `${id}::editor` : id);
    return row ? JSON.parse(row.value) : {};
  }
  async saveViewState(id: string, state: { scrollTop?: number; from?: number; to?: number }, mode: 'reader' | 'editor' = 'reader') {
    await this.db.runAsync('INSERT INTO view_states VALUES(?,?) ON CONFLICT(document_id) DO UPDATE SET value=excluded.value', mode === 'editor' ? `${id}::editor` : id, JSON.stringify(state));
  }
  async moveDocument(id: string, libraryId: string, parentId: string | null = null, position = Date.now()) {
    await this.db.withExclusiveTransactionAsync(async tx => {
      if (!await tx.getFirstAsync('SELECT id FROM knowledge_bases WHERE id=? AND deleted_at IS NULL', libraryId)) throw new Error('知识库不可用');
      if (parentId && !await tx.getFirstAsync('SELECT id FROM directory_entries WHERE id=? AND knowledge_base_id=? AND document_id IS NULL', parentId, libraryId)) throw new Error('分组不存在');
      const changed = await tx.runAsync("UPDATE documents SET knowledge_base_id=? WHERE id=? AND presentation='note' AND deleted_at IS NULL", libraryId, id);
      if (!changed.changes) throw new Error('笔记不存在或无法移动到知识库');
      await tx.runAsync('UPDATE directory_entries SET knowledge_base_id=?,parent_id=?,position=? WHERE document_id=?', libraryId, parentId, position, id);
      await tx.runAsync('INSERT INTO change_log(entity_type,entity_id,operation,created_at) VALUES(?,?,?,?)', 'document', id, 'move', Date.now());
    });
  }
  async recordView(id: string) {
    const time = Date.now();
    await retrySQLiteBusy(() => this.db.runAsync('INSERT INTO recent_views VALUES(?,?) ON CONFLICT(document_id) DO UPDATE SET viewed_at=excluded.viewed_at', id, time));
  }
  // The start page needs only list metadata, never the full document envelopes.
  async noteActivityPage(activity: NoteActivity, libraryId?: string, cursor?: DocumentCursor, pageSize = 64) {
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 256) throw new Error('分页大小无效');
    const scope = JSON.stringify(['notes', activity, libraryId]);
    const { where, args } = await this.filter({ presentation: 'note', libraryId });
    const viewed = activity === 'viewed';
    const time = viewed ? 'v.viewed_at' : 'd.updated_at';
    if (activity === 'pinned') where.push('d.pinned=1');
    where.push('k.deleted_at IS NULL', `NOT EXISTS (
      SELECT 1 FROM preferences p, json_each(p.value, '$.libraries') h
      WHERE p.key='hiddenData' AND h.value=k.id)`);
    if (cursor) {
      if (cursor.scope !== scope || !Number.isFinite(cursor.time)) throw new Error('分页位置无效，请刷新列表');
      where.push(`(${time},d.id)<(?,?)`);
      args.push(cursor.time, cursor.id);
    }
    const rows = await this.db.getAllAsync<NoteActivityItem>(`
      SELECT d.id,d.title,k.id AS libraryId,${time} AS time
      FROM documents d JOIN knowledge_bases k ON k.id=d.knowledge_base_id
      ${viewed ? 'JOIN recent_views v ON v.document_id=d.id' : ''}
      WHERE ${where.join(' AND ')} ORDER BY ${time} DESC,d.id DESC LIMIT ?`, ...args, pageSize + 1);
    const items = rows.slice(0, pageSize), last = items[items.length - 1];
    return { items, nextCursor: rows.length > pageSize ? { scope, id: last.id, time: last.time, pinned: 0 } : undefined };
  }
  async recentViews() {
    const rows = await this.db.getAllAsync<Row>(`${SELECT} JOIN recent_views v ON v.document_id=d.id WHERE d.deleted_at IS NULL ORDER BY v.viewed_at DESC LIMIT 10`);
    const hidden = await this.preference<{ documents: string[] }>('hiddenData', { documents: [] });
    return rows.map(fromRow).filter(d => !hidden.documents.includes(d.id));
  }
  async recordLibraryView(id: string) {
    const time = Date.now();
    await retrySQLiteBusy(() => this.db.runAsync(`
      INSERT INTO preferences(key,value)
      SELECT 'recentLibraryViews',json_object(?,?)
      WHERE EXISTS(SELECT 1 FROM knowledge_bases WHERE id=? AND deleted_at IS NULL)
      ON CONFLICT(key) DO UPDATE SET value=(
        SELECT json_group_object(key,value) FROM (
          SELECT key,value FROM json_each(json_patch(preferences.value,excluded.value))
          WHERE type IN ('integer','real') ORDER BY value DESC,key LIMIT 100
        )
      )`, id, time, id));
  }
  async recentBrowsing(scope: 'all' | 'notes' = 'all'): Promise<RecentBrowse[]> {
    const hidden = JSON.stringify(await this.preference('hiddenData', { documents: [], libraries: [] }));
    const documents = await this.db.getAllAsync<{ id: string; title: string; presentation: 'note' | 'memo'; library: string; viewedAt: number }>(`
      SELECT d.id,d.title,d.presentation,COALESCE(k.name,'') AS library,v.viewed_at AS viewedAt FROM recent_views v
      JOIN documents d ON d.id=v.document_id LEFT JOIN knowledge_bases k ON k.id=d.knowledge_base_id
      WHERE d.deleted_at IS NULL AND k.deleted_at IS NULL
      ${scope === 'notes' ? "AND d.presentation='note'" : ''}
      AND d.id NOT IN (SELECT value FROM json_each(?, '$.documents'))
      ORDER BY v.viewed_at DESC,d.id LIMIT 4`, hidden);
    const recent = documents.map(row => ({ ...row, kind: 'document' as const }));
    if (scope === 'notes') return recent;
    const libraries = await this.db.getAllAsync<{ id: string; title: string; count: number; viewedAt: number }>(`
      SELECT k.id,k.name AS title,CAST(v.value AS INTEGER) AS viewedAt,
      (SELECT count(*) FROM documents d WHERE d.knowledge_base_id=k.id AND d.deleted_at IS NULL AND d.presentation='note'
        AND d.id NOT IN (SELECT value FROM json_each(?, '$.documents'))) AS count
      FROM knowledge_bases k JOIN json_each((SELECT value FROM preferences WHERE key='recentLibraryViews')) v ON v.key=k.id
      WHERE k.deleted_at IS NULL AND k.id NOT IN (SELECT value FROM json_each(?, '$.libraries'))
      AND v.type IN ('integer','real') ORDER BY viewedAt DESC,k.id LIMIT 4`, hidden, hidden);
    return [...recent, ...libraries.map(row => ({ ...row, kind: 'library' as const }))]
      .sort((a, b) => b.viewedAt - a.viewedAt || a.id.localeCompare(b.id)).slice(0, 4);
  }
  async clearRecentBrowsing() {
    await this.db.withExclusiveTransactionAsync(async tx => {
      const row = await tx.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key=?', 'hiddenData');
      const hidden = (row ? JSON.parse(row.value) as { documents: string[]; libraries: string[] } | null : null) ?? { documents: [], libraries: [] };
      await tx.runAsync("DELETE FROM recent_views WHERE document_id NOT IN (SELECT value FROM json_each(?,'$.documents'))", JSON.stringify(hidden));
      const saved = await tx.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key=?', 'recentLibraryViews');
      const views = saved ? JSON.parse(saved.value) as Record<string, number> : {};
      const retained = Object.fromEntries(Object.entries(views).filter(([id]) => hidden.libraries.includes(id)));
      await tx.runAsync('INSERT INTO preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', 'recentLibraryViews', JSON.stringify(retained));
    });
  }
  async recordSearch(query: string) {
    if (query.trim()) await this.db.runAsync('INSERT INTO search_history VALUES(?,?) ON CONFLICT(query) DO UPDATE SET searched_at=excluded.searched_at', query.trim(), Date.now());
  }
  async searchHistory() { const hidden = await this.preference<{ since: number } | null>('hiddenData', null); return this.db.getAllAsync<{ query: string }>('SELECT query FROM search_history WHERE searched_at>=? ORDER BY searched_at DESC LIMIT 10', hidden?.since ?? 0); }
  async clearSearchHistory() { const hidden = await this.preference<{ since: number } | null>('hiddenData', null); await this.db.runAsync('DELETE FROM search_history WHERE searched_at>=?', hidden?.since ?? 0); }
  async identity(): Promise<{ id: string; createdAt: number }> {
    await this.db.runAsync('INSERT OR IGNORE INTO preferences VALUES(?,?)', 'identity', JSON.stringify({ id: randomUUID(), createdAt: Date.now() }));
    return this.preference('identity', { id: '', createdAt: 0 });
  }
  async preference<T>(key: string, fallback: T): Promise<T> {
    const row = await this.db.getFirstAsync<{ value: string }>('SELECT value FROM preferences WHERE key=?', key);
    return row ? JSON.parse(row.value) : fallback;
  }
  async setPreference(key: string, value: unknown) {
    await this.db.runAsync('INSERT INTO preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value));
  }
}
