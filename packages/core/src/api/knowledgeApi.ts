import type { ContentNode, DirectoryEntry, Document, KnowledgeBase } from '../domain/document';
import { extractText, normalizeSearch } from '../domain/document';
import { flattenDirectory } from '../domain/directory';
import type { DocumentRepository } from '../storage/DocumentRepository';

export type TimeInput = number | string;

export interface TimeRangeParams {
  createdAfter?: TimeInput;
  createdBefore?: TimeInput;
  updatedAfter?: TimeInput;
  updatedBefore?: TimeInput;
}

export interface LibrarySearchParams extends TimeRangeParams {
  query?: string;
  pinnedOnly?: boolean;
  limit?: number;
}

export interface ReadLibraryParams {
  id?: string;
  name?: string;
  includeNotes?: boolean;
  limit?: number;
}

export interface NoteSearchParams extends TimeRangeParams {
  query?: string;
  title?: string;
  libraryId?: string;
  libraryName?: string;
  tags?: string | string[];
  tagMatch?: 'any' | 'all';
  pinnedOnly?: boolean;
  limit?: number;
}

export interface ReadNoteParams {
  id?: string;
  title?: string;
  libraryId?: string;
  version?: 'latest' | 'published' | 'draft';
}

export interface MemoSearchParams extends TimeRangeParams {
  query?: string;
  tags?: string | string[];
  tagMatch?: 'any' | 'all';
  includeArchived?: boolean;
  limit?: number;
}

export interface ReadMemoParams {
  id: string;
}

export interface LibrarySummary {
  id: string;
  name: string;
  description: string;
  pinned: boolean;
  count: number;
  createdAt: number;
  updatedAt: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface DirectoryTreeItem {
  id: string;
  parentId: string | null;
  documentId: string | null;
  kind: 'node' | 'note';
  name: string;
  depth: number;
  pinned: boolean;
  path: string[];
}

export interface NoteSearchItem {
  id: string;
  title: string;
  libraryId: string;
  libraryName: string;
  tags: string[];
  pinned: boolean;
  snippet: string;
  score: number;
  createdAt: number;
  updatedAt: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface NoteDetail {
  id: string;
  title: string;
  libraryId: string;
  libraryName: string;
  version: 'published' | 'draft';
  revision: number;
  pinned: boolean;
  tags: string[];
  createdAt: number;
  updatedAt: number;
  createdAtIso: string;
  updatedAtIso: string;
  markdown: string;
  plainText: string;
}

export interface MemoSearchItem {
  id: string;
  title: string;
  tags: string[];
  pinned: boolean;
  snippet: string;
  score: number;
  createdAt: number;
  updatedAt: number;
  createdAtIso: string;
  updatedAtIso: string;
}

export interface MemoDetail {
  revision: number;
  id: string;
  title: string;
  tags: string[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
  createdAtIso: string;
  updatedAtIso: string;
  markdown: string;
  plainText: string;
}

export interface KnowledgeToolSpec {
  name: string;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

export const KNOWLEDGE_API_TOOLS: KnowledgeToolSpec[] = [
  {
    name: 'search_libraries',
    description: '查找或列出知识库，支持按名称/简介模糊查询、置顶筛选和创建/更新时间范围过滤。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '模糊关键词（匹配知识库名称和简介）' },
        pinnedOnly: { type: 'boolean', description: '是否仅返回置顶知识库' },
        createdAfter: { type: 'string', description: '创建时间下限（ISO 日期如 2026-11-01 或毫秒时间戳）' },
        createdBefore: { type: 'string', description: '创建时间上限（ISO 日期或毫秒时间戳）' },
        updatedAfter: { type: 'string', description: '更新时间下限（ISO 日期或毫秒时间戳）' },
        updatedBefore: { type: 'string', description: '更新时间上限（ISO 日期或毫秒时间戳）' },
        limit: { type: 'number', description: '返回条数上限，默认 50' },
      },
    },
  },
  {
    name: 'read_library',
    description: '读取指定知识库的详细信息、层级目录结构及笔记列表，支持按 id 或名称定位。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '知识库 ID' },
        name: { type: 'string', description: '知识库名称（支持模糊匹配）' },
        includeNotes: { type: 'boolean', description: '是否附带笔记摘要列表，默认 true' },
        limit: { type: 'number', description: '笔记摘要上限，默认 100' },
      },
    },
  },
  {
    name: 'search_notes',
    description: '查找笔记，支持正文/标题模糊搜索、按标题筛选、按知识库筛选、按标签筛选、时间范围过滤和置顶筛选。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '模糊关键词（匹配标题、正文和标签）' },
        title: { type: 'string', description: '按标题模糊匹配' },
        libraryId: { type: 'string', description: '限定知识库 ID' },
        libraryName: { type: 'string', description: '限定知识库名称（模糊匹配）' },
        tags: { type: 'array', items: { type: 'string' }, description: '标签列表筛选' },
        tagMatch: { type: 'string', enum: ['any', 'all'], description: '多标签匹配方式：any（默认）或 all' },
        pinnedOnly: { type: 'boolean', description: '是否仅返回置顶笔记' },
        createdAfter: { type: 'string', description: '创建时间下限（ISO 日期或时间戳）' },
        createdBefore: { type: 'string', description: '创建时间上限（ISO 日期或时间戳）' },
        updatedAfter: { type: 'string', description: '更新时间下限（ISO 日期或时间戳）' },
        updatedBefore: { type: 'string', description: '更新时间上限（ISO 日期或时间戳）' },
        limit: { type: 'number', description: '返回条数上限，默认 30' },
      },
    },
  },
  {
    name: 'read_note',
    description: '读取单篇笔记的完整 Markdown 正文、纯文本与元信息，支持按 id 或标题查找。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '笔记 ID' },
        title: { type: 'string', description: '笔记标题（未传 id 时按标题模糊定位）' },
        libraryId: { type: 'string', description: '配合 title 使用以缩小知识库范围' },
        version: { type: 'string', enum: ['latest', 'published', 'draft'], description: '读取版本：latest（默认，优先最新草稿）、published 或 draft' },
      },
    },
  },
  {
    name: 'search_memos',
    description: '查找小记，支持正文/标签模糊查询、标签筛选、归档筛选和创建/更新时间范围过滤。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '模糊关键词（匹配小记正文与标签）' },
        tags: { type: 'array', items: { type: 'string' }, description: '标签列表筛选' },
        tagMatch: { type: 'string', enum: ['any', 'all'], description: '多标签匹配方式：any（默认）或 all' },
        includeArchived: { type: 'boolean', description: '是否包含已归档小记，默认 false' },
        createdAfter: { type: 'string', description: '创建时间下限（ISO 日期或时间戳）' },
        createdBefore: { type: 'string', description: '创建时间上限（ISO 日期或时间戳）' },
        updatedAfter: { type: 'string', description: '更新时间下限（ISO 日期或时间戳）' },
        updatedBefore: { type: 'string', description: '更新时间上限（ISO 日期或时间戳）' },
        limit: { type: 'number', description: '返回条数上限，默认 30' },
      },
    },
  },
  {
    name: 'read_memo',
    description: '读取单条小记的完整内容、标签和时间信息。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: '小记 ID' },
      },
      required: ['id'],
    },
  },
  {
    name: 'list_memo_tags',
    description: '列出所有小记标签及对应数量。',
    inputSchema: {
      type: 'object',
      properties: {
        includeArchived: { type: 'boolean', description: '是否统计归档小记的标签，默认 false' },
      },
    },
  },
];

export function parseTimeBoundary(value: TimeInput | undefined, endOfDay = false): number | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  const trimmed = String(value).trim();
  if (!trimmed) return undefined;
  if (/^\d{10,13}$/.test(trimmed)) {
    const num = Number(trimmed);
    return trimmed.length === 10 ? num * 1000 : num;
  }
  const dateOnly = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (dateOnly) {
    const [, y, m, d] = dateOnly;
    const date = endOfDay
      ? new Date(Number(y), Number(m) - 1, Number(d), 23, 59, 59, 999)
      : new Date(Number(y), Number(m) - 1, Number(d), 0, 0, 0, 0);
    return Number.isNaN(date.getTime()) ? undefined : date.getTime();
  }
  const parsed = Date.parse(trimmed);
  return Number.isNaN(parsed) ? undefined : parsed;
}

export function matchesTimeRange(item: { createdAt: number; updatedAt: number }, params?: TimeRangeParams): boolean {
  if (!params) return true;
  const ca = parseTimeBoundary(params.createdAfter, false);
  const cb = parseTimeBoundary(params.createdBefore, true);
  const ua = parseTimeBoundary(params.updatedAfter, false);
  const ub = parseTimeBoundary(params.updatedBefore, true);
  if (ca !== undefined && item.createdAt < ca) return false;
  if (cb !== undefined && item.createdAt > cb) return false;
  if (ua !== undefined && item.updatedAt < ua) return false;
  if (ub !== undefined && item.updatedAt > ub) return false;
  return true;
}

/**
 * Fuzzy score for Chinese/English text:
 * - Exact normalized match -> 100
 * - Substring match -> 80
 * - All whitespace-separated tokens match -> 65
 * - Ordered character subsequence match -> 35..55
 * - No match -> 0
 */
export function fuzzyScore(haystack: string, needle: string): number {
  const q = normalizeSearch(needle);
  if (!q) return 1;
  const h = normalizeSearch(haystack);
  if (!h) return 0;
  if (h === q) return 100;
  if (h.includes(q)) return 80;
  const tokens = q.split(' ').filter(Boolean);
  if (tokens.length > 1 && tokens.every(token => h.includes(token))) return 65;
  // Ordered subsequence match for compact fuzzy queries (e.g. "三栏笔记" -> "桌面三栏阅读与写作体验笔记")
  const compact = q.replace(/\s+/g, '');
  if (compact.length >= 2) {
    let pos = 0;
    let gaps = 0;
    for (const ch of compact) {
      const idx = h.indexOf(ch, pos);
      if (idx < 0) return 0;
      if (idx > pos) gaps += idx - pos;
      pos = idx + 1;
    }
    return Math.max(35, 55 - Math.min(20, Math.floor(gaps / 4)));
  }
  return 0;
}

function normalizeTagList(tags?: string | string[]): string[] {
  if (!tags) return [];
  const raw = Array.isArray(tags) ? tags : tags.split(/[,，]/);
  return [...new Set(raw.map(t => normalizeSearch(t)).filter(Boolean))];
}

function matchesTags(itemTags: string[], required: string[], mode: 'any' | 'all' = 'any'): boolean {
  if (!required.length) return true;
  const normalized = itemTags.map(t => normalizeSearch(t));
  if (mode === 'all') return required.every(req => normalized.some(t => t === req || t.includes(req)));
  return required.some(req => normalized.some(t => t === req || t.includes(req)));
}

function renderInline(nodes?: ContentNode[]): string {
  if (!nodes?.length) return '';
  return nodes.map(node => {
    if (node.type === 'yuInline') return String(node.attrs?.label ?? '');
    if (node.type === 'hardBreak') return '\n';
    if (node.type === 'text') {
      let text = node.text ?? '';
      for (const mark of node.marks ?? []) {
        if (mark.type === 'code') text = `\`${text}\``;
        else if (mark.type === 'bold') text = `**${text}**`;
        else if (mark.type === 'italic') text = `*${text}*`;
        else if (mark.type === 'strike') text = `~~${text}~~`;
        else if (mark.type === 'link' && typeof mark.attrs?.href === 'string') text = `[${text}](${mark.attrs.href})`;
      }
      return text;
    }
    if (node.type === 'image') {
      const alt = typeof node.attrs?.alt === 'string' ? node.attrs.alt : '图片';
      const src = typeof node.attrs?.src === 'string' ? node.attrs.src : '';
      return src ? `![${alt}](${src})` : `[图片: ${alt}]`;
    }
    if (node.type === 'documentLink' || node.type === 'documentEmbed') {
      const title = typeof node.attrs?.title === 'string' ? node.attrs.title : String(node.attrs?.documentId ?? '引用文档');
      return `[[${title}]]`;
    }
    return renderInline(node.content);
  }).join('');
}

// Match the top-level fences accepted by the desktop MCP writer. Longer
// delimiters keep literal backticks inside a fold or summary intact.
function knowledgeBlock(node: ContentNode): string {
  const a = node.attrs ?? {};
  const fence = (info: string, body: string) => {
    const ticks = '`'.repeat((body.match(/`+/g) ?? []).reduce((n, run) => Math.max(n, run.length + 1), 3));
    return ticks + info + '\n' + body + '\n' + ticks;
  };
  if (node.type === 'yuCard' && a.kind === 'bookmark' && a.url) {
    return fence('yuji-bookmark', JSON.stringify({ url: a.url, title: a.label || a.url, summary: a.detail || '' }));
  }
  if (node.type === 'yuCard' && a.kind === 'math') return fence('yuji-math', String(a.label ?? ''));
  if (node.type === 'fold' || node.type === 'callout') {
    const info = node.type === 'fold' ? 'yuji-fold ' + String(a.label || '折叠内容').replace(/[\r\n`]/g, ' ')
      : 'yuji-callout ' + (a.tone || 'blue');
    return fence(info, (node.content ?? []).map(child => contentNodeToMarkdown(child)).join('\n\n'));
  }
  return contentNodeToMarkdown(node);
}

export function contentNodeToMarkdown(node: ContentNode, depth = 0): string {
  if (!node) return '';
  switch (node.type) {
    case 'yuCard': return [node.attrs?.label,node.attrs?.detail].filter(Boolean).join(' ');
    case 'fold': return [node.attrs?.label,...(node.content ?? []).map(child=>contentNodeToMarkdown(child,depth))].join('\n');
    case 'callout': case 'column': case 'columns':
      return (node.content ?? []).map(child => contentNodeToMarkdown(child, 0)).filter(Boolean).join('\n\n');
    case 'doc':
      return (node.content ?? []).map(knowledgeBlock).filter(Boolean).join('\n\n');
    case 'heading': {
      const level = Math.max(1, Math.min(6, Number(node.attrs?.level) || 1));
      return `${'#'.repeat(level)} ${renderInline(node.content)}`.trim();
    }
    case 'paragraph':
      return renderInline(node.content);
    case 'blockquote':
      return (node.content ?? [])
        .map(child => contentNodeToMarkdown(child, depth))
        .join('\n')
        .split('\n')
        .map(line => `> ${line}`)
        .join('\n');
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : '';
      const code = (node.content ?? []).map(c => c.text ?? '').join('');
      return `\`\`\`${lang}\n${code}\n\`\`\``;
    }
    case 'bulletList':
      return (node.content ?? [])
        .map(item => {
          const text = (item.content ?? []).map(c => contentNodeToMarkdown(c, depth + 1)).join('\n');
          const [first, ...rest] = text.split('\n');
          return [`${'  '.repeat(depth)}- ${first ?? ''}`, ...rest.map(l => `${'  '.repeat(depth)}  ${l}`)].join('\n');
        })
        .join('\n');
    case 'orderedList':
      return (node.content ?? [])
        .map((item, idx) => {
          const text = (item.content ?? []).map(c => contentNodeToMarkdown(c, depth + 1)).join('\n');
          const [first, ...rest] = text.split('\n');
          return [`${'  '.repeat(depth)}${idx + 1}. ${first ?? ''}`, ...rest.map(l => `${'  '.repeat(depth)}   ${l}`)].join('\n');
        })
        .join('\n');
    case 'taskList':
      return (node.content ?? [])
        .map(item => {
          const checked = item.attrs?.checked ? 'x' : ' ';
          const text = (item.content ?? []).map(c => contentNodeToMarkdown(c, depth + 1)).join('\n');
          const [first, ...rest] = text.split('\n');
          return [`${'  '.repeat(depth)}- [${checked}] ${first ?? ''}`, ...rest.map(l => `${'  '.repeat(depth)}  ${l}`)].join('\n');
        })
        .join('\n');
    case 'horizontalRule':
      return '---';
    case 'table': {
      const rows = (node.content ?? []).map(row =>
        (row.content ?? []).map(cell =>
          (cell.content ?? []).map(c => contentNodeToMarkdown(c, 0)).join(' ').replace(/\n+/g, ' ').replace(/\|/g, '\\|'),
        ),
      );
      if (!rows.length) return '';
      const header = `| ${rows[0].join(' | ')} |`;
      const sep = `| ${rows[0].map(() => '---').join(' | ')} |`;
      const body = rows.slice(1).map(r => `| ${r.join(' | ')} |`);
      return [header, sep, ...body].join('\n');
    }
    case 'image':
      return renderInline([node]);
    default:
      return (node.content ?? []).map(child => contentNodeToMarkdown(child, depth)).filter(Boolean).join('\n');
  }
}

function buildSnippet(text: string, query?: string, maxLen = 140): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (!query?.trim()) return clean.slice(0, maxLen) + (clean.length > maxLen ? '…' : '');
  const q = normalizeSearch(query);
  const lower = normalizeSearch(clean);
  const idx = lower.indexOf(q);
  if (idx < 0) return clean.slice(0, maxLen) + (clean.length > maxLen ? '…' : '');
  const start = Math.max(0, idx - 36);
  const end = Math.min(clean.length, start + maxLen);
  return `${start > 0 ? '…' : ''}${clean.slice(start, end)}${end < clean.length ? '…' : ''}`;
}

function toLibrarySummary(lib: KnowledgeBase): LibrarySummary {
  return {
    id: lib.id,
    name: lib.name,
    description: lib.description,
    pinned: !!lib.pinned,
    count: lib.count,
    createdAt: lib.createdAt,
    updatedAt: lib.updatedAt,
    createdAtIso: new Date(lib.createdAt).toISOString(),
    updatedAtIso: new Date(lib.updatedAt).toISOString(),
  };
}

function buildDirectoryTree(libraryName: string, entries: DirectoryEntry[]): DirectoryTreeItem[] {
  const rows = flattenDirectory(entries, Object.fromEntries(entries.filter(e => !e.documentId).map(e => [e.id, true])));
  const byId = new Map(entries.map(e => [e.id, e]));
  return rows.map(({ item, depth }) => {
    const ancestors: string[] = [];
    let parentId = item.parentId;
    const seen = new Set<string>();
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId);
      const p = byId.get(parentId);
      if (!p) break;
      ancestors.unshift(p.name);
      parentId = p.parentId;
    }
    return {
      id: item.id,
      parentId: item.parentId,
      documentId: item.documentId,
      kind: item.documentId ? 'note' : 'node',
      name: item.name || (item.documentId ? '无标题笔记' : '未命名节点'),
      depth,
      pinned: !!item.pinned,
      path: [libraryName, ...ancestors],
    };
  });
}

export function createKnowledgeApi(repo: DocumentRepository, scope?: { libraries: string[] | null; memos: boolean }) {
  const visibleLibraries = async () => (await repo.libraries()).filter(l => !scope?.libraries || scope.libraries.includes(l.id));
  const checkMemos = () => {
    if (scope && !scope.memos) throw new Error('未授权访问小记');
  };
  const hiddenIds = async () => new Set((await repo.preference<{ documents: string[] }>('hiddenData', { documents: [] })).documents);

  const searchLibraries = async (params: LibrarySearchParams = {}) => {
    const libraries = await visibleLibraries();
    const limit = Math.max(1, Math.min(200, Number(params.limit) || 50));
    const scored = libraries
      .filter(lib => {
        if (params.pinnedOnly && !lib.pinned) return false;
        if (!matchesTimeRange(lib, params)) return false;
        return true;
      })
      .map(lib => {
        const score = params.query?.trim()
          ? Math.max(fuzzyScore(lib.name, params.query) * 1.2, fuzzyScore(lib.description, params.query))
          : 1;
        return { lib, score };
      })
      .filter(entry => entry.score > 0)
      .sort((a, b) => Number(!!b.lib.pinned) - Number(!!a.lib.pinned) || b.score - a.score || b.lib.updatedAt - a.lib.updatedAt);

    return {
      total: scored.length,
      items: scored.slice(0, limit).map(entry => toLibrarySummary(entry.lib)),
    };
  };

  const readLibrary = async (params: ReadLibraryParams) => {
    const libraries = await visibleLibraries();
    let target: KnowledgeBase | undefined;
    if (params.id) {
      target = libraries.find(l => l.id === params.id);
    } else if (params.name?.trim()) {
      const ranked = libraries
        .map(l => ({ l, score: fuzzyScore(l.name, params.name!) }))
        .filter(x => x.score > 0)
        .sort((a, b) => b.score - a.score || b.l.updatedAt - a.l.updatedAt);
      target = ranked[0]?.l;
    }
    if (!target) throw new Error('未找到指定的知识库');
    const hidden = scope ? await hiddenIds() : undefined;
    const [entries, docs] = await Promise.all([
      repo.directory(target.id),
      params.includeNotes === false ? Promise.resolve([] as Document[]) : repo.list({ libraryId: target.id, presentation: 'note', limit: Math.max(1, Math.min(500, Number(params.limit) || 100)) }),
    ]);
    return {
      library: toLibrarySummary(target),
      directory: buildDirectoryTree(target.name, entries.filter(e => !e.documentId || !hidden?.has(e.documentId))),
      notes: docs.map(doc => ({
        id: doc.id,
        title: doc.title || '无标题笔记',
        libraryId: target!.id,
        libraryName: target!.name,
        tags: doc.tags,
        pinned: doc.pinned,
        snippet: buildSnippet(extractText(doc.content.payload)),
        score: 1,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
        createdAtIso: new Date(doc.createdAt).toISOString(),
        updatedAtIso: new Date(doc.updatedAt).toISOString(),
      })),
    };
  };

  const searchNotes = async (params: NoteSearchParams = {}) => {
    const libraries = await visibleLibraries();
    const libMap = new Map(libraries.map(l => [l.id, l]));
    let libraryIds: Set<string> | null = null;
    if (params.libraryId) {
      libraryIds = new Set([params.libraryId]);
    } else if (params.libraryName?.trim()) {
      const matched = libraries.filter(l => fuzzyScore(l.name, params.libraryName!) > 0).map(l => l.id);
      libraryIds = new Set(matched);
      if (!matched.length) return { total: 0, items: [] as NoteSearchItem[] };
    }
    const requiredTags = normalizeTagList(params.tags);
    const docs = await repo.list({ presentation: 'note', libraryId: params.libraryId, libraryIds: scope ? [...libMap.keys()] : undefined });
    const limit = Math.max(1, Math.min(200, Number(params.limit) || 30));

    const scored: NoteSearchItem[] = [];
    for (const doc of docs) {
      if (doc.knowledgeBaseId === null || (scope && !libMap.has(doc.knowledgeBaseId)) || (libraryIds && !libraryIds.has(doc.knowledgeBaseId))) continue;
      if (params.pinnedOnly && !doc.pinned) continue;
      if (!matchesTimeRange(doc, params)) continue;
      if (!matchesTags(doc.tags, requiredTags, params.tagMatch ?? 'any')) continue;

      const titleText = doc.title || '无标题笔记';
      const plainText = extractText(doc.content.payload);
      let score = 1;
      if (params.title?.trim()) {
        const titleScore = fuzzyScore(titleText, params.title);
        if (titleScore <= 0) continue;
        score += titleScore * 1.5;
      }
      if (params.query?.trim()) {
        const titleScore = fuzzyScore(titleText, params.query) * 1.4;
        const bodyScore = fuzzyScore(plainText, params.query);
        const tagScore = fuzzyScore(doc.tags.join(' '), params.query) * 1.1;
        const best = Math.max(titleScore, bodyScore, tagScore);
        if (best <= 0) continue;
        score += best;
      }
      scored.push({
        id: doc.id,
        title: titleText,
        libraryId: doc.knowledgeBaseId,
        libraryName: libMap.get(doc.knowledgeBaseId)?.name ?? '',
        tags: doc.tags,
        pinned: doc.pinned,
        snippet: buildSnippet(plainText, params.query),
        score,
        createdAt: doc.createdAt,
        updatedAt: doc.updatedAt,
        createdAtIso: new Date(doc.createdAt).toISOString(),
        updatedAtIso: new Date(doc.updatedAt).toISOString(),
      });
    }

    scored.sort((a, b) => b.score - a.score || Number(b.pinned) - Number(a.pinned) || b.updatedAt - a.updatedAt);
    return { total: scored.length, items: scored.slice(0, limit) };
  };

  const readNote = async (params: ReadNoteParams): Promise<NoteDetail> => {
    let targetId = params.id;
    if (!targetId && params.title?.trim()) {
      const found = await searchNotes({ title: params.title, libraryId: params.libraryId, limit: 1 });
      targetId = found.items[0]?.id;
    }
    if (!targetId) throw new Error('请提供笔记 ID 或标题');
    const doc = scope ? await repo.getVisible(targetId, 'note', scope.libraries) : await repo.get(targetId);
    if (!doc || doc.deletedAt !== null || doc.presentation !== 'note' || doc.knowledgeBaseId === null) throw new Error('未找到指定的笔记');

    const libraries = await visibleLibraries();
    if (scope && !libraries.some(l => l.id === doc.knowledgeBaseId))
      throw new Error('未找到指定的笔记');
    const libraryName = libraries.find(l => l.id === doc.knowledgeBaseId)?.name ?? '';
    const requestedVersion = params.version ?? 'latest';
    const published = requestedVersion === 'draft' ? null : await repo.published(doc.id);
    const usePublished = requestedVersion === 'published' && !!published;
    const activeTitle = (usePublished ? published!.title : doc.title) || '无标题笔记';
    const activeContent = usePublished ? published!.content : doc.content;
    const activeUpdatedAt = usePublished ? published!.updatedAt : doc.updatedAt;
    const activeRevision = usePublished ? published!.revision : doc.revision;

    return {
      id: doc.id,
      title: activeTitle,
      libraryId: doc.knowledgeBaseId,
      libraryName,
      version: usePublished ? 'published' : 'draft',
      revision: activeRevision,
      pinned: doc.pinned,
      tags: doc.tags,
      createdAt: doc.createdAt,
      updatedAt: activeUpdatedAt,
      createdAtIso: new Date(doc.createdAt).toISOString(),
      updatedAtIso: new Date(activeUpdatedAt).toISOString(),
      markdown: contentNodeToMarkdown(activeContent.payload),
      plainText: extractText(activeContent.payload),
    };
  };

  const searchMemos = async (params: MemoSearchParams = {}) => {
    checkMemos();
    const activeMemos = await repo.list({ presentation: 'memo', archived: false });
    const archivedMemos = params.includeArchived ? await repo.list({ presentation: 'memo', archived: true }) : [];
    const allMemos = [...activeMemos, ...archivedMemos];
    const requiredTags = normalizeTagList(params.tags);
    const limit = Math.max(1, Math.min(200, Number(params.limit) || 30));

    const scored: MemoSearchItem[] = [];
    for (const memo of allMemos) {
      if (!matchesTimeRange(memo, params)) continue;
      if (!matchesTags(memo.tags, requiredTags, params.tagMatch ?? 'any')) continue;
      const plainText = extractText(memo.content.payload);
      let score = 1;
      if (params.query?.trim()) {
        const bodyScore = fuzzyScore(plainText, params.query);
        const tagScore = fuzzyScore(memo.tags.join(' '), params.query) * 1.2;
        const titleScore = fuzzyScore(memo.title, params.query) * 1.1;
        const best = Math.max(bodyScore, tagScore, titleScore);
        if (best <= 0) continue;
        score += best;
      }
      scored.push({
        id: memo.id,
        title: memo.title || buildSnippet(plainText, undefined, 32) || '无标题小记',
        tags: memo.tags,
        pinned: memo.pinned,
        snippet: buildSnippet(plainText, params.query),
        score,
        createdAt: memo.createdAt,
        updatedAt: memo.updatedAt,
        createdAtIso: new Date(memo.createdAt).toISOString(),
        updatedAtIso: new Date(memo.updatedAt).toISOString(),
      });
    }

    scored.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt);
    return { total: scored.length, items: scored.slice(0, limit) };
  };

  const readMemo = async (params: ReadMemoParams): Promise<MemoDetail> => {
    checkMemos();
    if (!params.id) throw new Error('请提供小记 ID');
    const doc = scope ? await repo.getVisible(params.id, 'memo', null) : await repo.get(params.id);
    if (!doc || doc.deletedAt !== null || doc.presentation !== 'memo') throw new Error('未找到指定的小记');
    const plainText = extractText(doc.content.payload);
    return {
      id: doc.id,
      title: doc.title || buildSnippet(plainText, undefined, 32) || '无标题小记',
      revision: doc.revision,
      tags: doc.tags,
      pinned: doc.pinned,
      createdAt: doc.createdAt,
      updatedAt: doc.updatedAt,
      createdAtIso: new Date(doc.createdAt).toISOString(),
      updatedAtIso: new Date(doc.updatedAt).toISOString(),
      markdown: contentNodeToMarkdown(doc.content.payload),
      plainText,
    };
  };

  const listMemoTags = async (params: { includeArchived?: boolean } = {}) => {
    checkMemos();
    const active = await repo.memoTags(false);
    if (!params.includeArchived) return { items: active };
    const archived = await repo.memoTags(true);
    const merged = new Map<string, number>();
    for (const row of [...active, ...archived]) merged.set(row.tag, (merged.get(row.tag) ?? 0) + row.count);
    return {
      items: [...merged.entries()]
        .map(([tag, count]) => ({ tag, count }))
        .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN')),
    };
  };

  const executeTool = async (name: string, args: Record<string, unknown> = {}) => {
    try {
      switch (name) {
        case 'search_libraries':
          return { ok: true as const, data: await searchLibraries(args as LibrarySearchParams) };
        case 'read_library':
          return { ok: true as const, data: await readLibrary(args as unknown as ReadLibraryParams) };
        case 'search_notes':
          return { ok: true as const, data: await searchNotes(args as NoteSearchParams) };
        case 'read_note':
          return { ok: true as const, data: await readNote(args as ReadNoteParams) };
        case 'search_memos':
          return { ok: true as const, data: await searchMemos(args as MemoSearchParams) };
        case 'read_memo':
          return { ok: true as const, data: await readMemo(args as unknown as ReadMemoParams) };
        case 'list_memo_tags':
          return { ok: true as const, data: await listMemoTags(args as { includeArchived?: boolean }) };
        default:
          return { ok: false as const, error: `未知的数据接口工具：${name}` };
      }
    } catch (error) {
      return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
    }
  };

  return {
    tools: KNOWLEDGE_API_TOOLS,
    searchLibraries,
    readLibrary,
    searchNotes,
    readNote,
    searchMemos,
    readMemo,
    listMemoTags,
    executeTool,
  };
}

export type KnowledgeApi = ReturnType<typeof createKnowledgeApi>;
