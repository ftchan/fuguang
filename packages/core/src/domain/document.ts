export interface ContentNode {
  type: string;
  attrs?: Record<string, unknown>;
  text?: string;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: ContentNode[];
}

export interface ContentEnvelope {
  type: string;
  schemaVersion: number;
  payload: ContentNode;
}

export interface Draft {
  id: string;
  title: string;
  revision: number;
  content: ContentEnvelope;
  updatedAt: number;
}

export const LAB_DOCUMENT_ID = 'editor-validation';
export const emptyContent: ContentEnvelope = {
  type: 'richtext', schemaVersion: 1,
  payload: { type: 'doc', content: [{ type: 'paragraph' }] },
};

// Unknown types and newer schemas must never enter the editable editor.
export function canEdit(content: ContentEnvelope): boolean {
  const allowed = new Set(['doc', 'text', 'paragraph', 'heading', 'bulletList', 'orderedList', 'listItem', 'taskList', 'taskItem', 'blockquote', 'image', 'codeBlock', 'hardBreak', 'horizontalRule', 'callout', 'columns', 'column', 'fold', 'yuCard', 'yuInline', 'table', 'tableRow', 'tableCell', 'tableHeader', 'documentLink', 'documentEmbed']);
  const check = (node: ContentNode): boolean => !!node && typeof node === 'object' && allowed.has(node.type) && (node.content ?? []).every(check)
    && (node.marks ?? []).every(mark => ['bold', 'italic', 'strike', 'underline', 'code', 'link', 'highlight', 'textStyle', 'sup', 'sub', 'gradient'].includes(mark.type));
  return content.type === 'richtext' && content.schemaVersion === 1 && check(content.payload);
}

export interface KnowledgeBase {
  id: string; name: string; description: string; cover: string; pinned?: boolean;
  createdAt: number; updatedAt: number; deletedAt: number | null; count: number;
}
export interface Document extends Draft {
  knowledgeBaseId: string | null; presentation: 'note' | 'memo';
  createdAt: number; deletedAt: number | null; deleteBatchId: string | null;
  pinned: boolean; tags: string[]; searchText: string;
}
export interface DirectoryEntry {
  id: string; knowledgeBaseId: string; parentId: string | null;
  documentId: string | null; name: string; position: number; pinned?: boolean;
}
export interface DocumentReference {
  sourceBlockId: string | null; targetDocumentId: string;
  targetBlockId: string | null; kind: 'link' | 'embed';
}
export interface DocumentType {
  type: string; schemaVersion: number;
  validate(content: ContentEnvelope): boolean;
  searchText(content: ContentEnvelope): string;
  references(content: ContentEnvelope): DocumentReference[];
}
export const normalizeSearch = (text: string) => text.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim();
export function extractText(node: ContentNode): string {
  const label = ['yuCard','yuInline','fold'].includes(node.type) ? [node.attrs?.label,node.attrs?.detail].filter(Boolean).join(' ') : ''
  return [node.text ?? label, ...(node.content ?? []).map(extractText)].filter(Boolean).join(node.type === 'paragraph' ? '' : ' ');
}
export function extractReferences(node: ContentNode, blockId: string | null = null): DocumentReference[] {
  const currentBlock = typeof node.attrs?.id === 'string' ? node.attrs.id : blockId;
  const refs: DocumentReference[] = [];
  if ((['documentLink', 'documentEmbed'].includes(node.type) || (node.type==='yuInline' && node.attrs?.kind==='note')) && typeof node.attrs?.documentId === 'string') {
    refs.push({ sourceBlockId: currentBlock, targetDocumentId: node.attrs.documentId,
      targetBlockId: typeof node.attrs.blockId === 'string' ? node.attrs.blockId : null,
      kind: node.type === 'documentEmbed' ? 'embed' : 'link' });
  }
  return [...refs, ...(node.content ?? []).flatMap(child => extractReferences(child, currentBlock))];
}
export class DocumentTypeRegistry {
  private readonly types = new Map<string, DocumentType>();
  register(type: DocumentType) { this.types.set(type.type, type); }
  get(content: ContentEnvelope) {
    const type = this.types.get(content.type);
    return type && type.schemaVersion === content.schemaVersion ? type : undefined;
  }
}
export const documentTypes = new DocumentTypeRegistry();
documentTypes.register({ type: 'richtext', schemaVersion: 1, validate: canEdit,
  searchText: c => extractText(c.payload), references: c => extractReferences(c.payload) });
