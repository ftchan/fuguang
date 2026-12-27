import { preferenceQueue } from '@yumo/core/storage/preferenceQueue.ts'
import { create } from 'zustand';
import type { DocumentRepository } from '../storage/DocumentRepository';
export const defaultEditorPreferences = { showWordCount: true, spellcheck: false, markdownShortcuts: true, startPage: 'index' as 'index' | 'memos' | 'last', defaultLibrary: 'inbox' };
export type EditorPreferences = typeof defaultEditorPreferences;
export const useEditorPreferences = create<EditorPreferences>(() => ({ ...defaultEditorPreferences }));
const writes = preferenceQueue<EditorPreferences>(
  useEditorPreferences.getState,
  value => useEditorPreferences.setState(value),
);
export function updateEditorPreferences(repo: DocumentRepository, change: Partial<EditorPreferences>) {
  return writes.update(change, value => repo.setPreference('editorPreferences', value));
}
export async function defaultLibrary(repo: DocumentRepository) {
  const preferred = useEditorPreferences.getState().defaultLibrary;
  return (await repo.libraries()).some(k => k.id === preferred) ? preferred : 'inbox';
}
