import type { KnowledgeBase } from './document';
export function sortLibraries(libraries: KnowledgeBase[], sort: 'updated' | 'name' | 'created') {
  return [...libraries].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || (sort === 'name' ? a.name.localeCompare(b.name, 'zh-CN') : sort === 'created' ? b.createdAt - a.createdAt : b.updatedAt - a.updatedAt));
}
