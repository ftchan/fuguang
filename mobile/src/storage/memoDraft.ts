import type { ContentNode } from '../domain/document';
import type { DocumentRepository } from './DocumentRepository';

export type MemoDraft = { payload: ContentNode; tags: string[]; tagDraft: string };
// New items have no document id. Never put them in documents or the sync queue.
export function memoDraftStore(repo: DocumentRepository, task: boolean) {
  const id = task ? 'mobile.new-task' : 'mobile.new-memo';
  return {
    async read(): Promise<MemoDraft | undefined> {
      const row = await repo.db.getFirstAsync<{ content: string }>('SELECT content FROM editor_drafts WHERE id=?', id);
      return row ? JSON.parse(row.content) : undefined;
    },
    write(value: MemoDraft) {
      return repo.db.runAsync(
        "INSERT INTO editor_drafts(id,title,revision,content,updated_at) VALUES(?,'',1,?,?) ON CONFLICT(id) DO UPDATE SET content=excluded.content,revision=editor_drafts.revision+1,updated_at=excluded.updated_at",
        id,
        JSON.stringify(value),
        Date.now(),
      );
    },
    clear() {
      return repo.db.runAsync('DELETE FROM editor_drafts WHERE id=?', id);
    },
  };
}

// Both inline composers can have debounced writes when Android handles Back.
const inlineDrafts = new Set<() => Promise<void>>();
export function registerInlineDraft(flush: () => Promise<void>) {
  inlineDrafts.add(flush);
  return () => { inlineDrafts.delete(flush); };
}

export async function flushInlineDrafts() {
  await Promise.all(Array.from(inlineDrafts, flush => flush()));
}
