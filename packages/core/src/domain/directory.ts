import type { DirectoryEntry } from './document';

/** Linear traversal without recursive JS/React trees, even for deeply nested imports. */
export function flattenDirectory(entries: DirectoryEntry[], expanded: Record<string, boolean> = {}, allFolders = false) {
  const children = new Map<string | null, DirectoryEntry[]>();
  for (const item of entries) {
    if (allFolders && item.documentId) continue;
    const siblings = children.get(item.parentId) ?? [];
    siblings.push(item); children.set(item.parentId, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
  }
  const stack = (children.get(null) ?? []).map(item => ({ item, depth: 0 })).reverse();
  const seen = new Set<string>(), rows: { item: DirectoryEntry; depth: number; open: boolean }[] = [];
  while (stack.length) {
    const row = stack.pop()!;
    if (seen.has(row.item.id)) continue;
    seen.add(row.item.id);
    const open = !row.item.documentId && (allFolders || (expanded[row.item.id] ?? row.depth === 0));
    rows.push({ ...row, open });
    if (open) {
      const nested = children.get(row.item.id) ?? [];
      for (let index = nested.length - 1; index >= 0; index--) stack.push({ item: nested[index], depth: row.depth + 1 });
    }
  }
  return rows;
}

export type DirectoryRow = ReturnType<typeof flattenDirectory>[number];
export type DirectoryDragTarget = { id: string; before: boolean; inside?: boolean };
export type DirectoryProjectedRow = DirectoryRow & { placeholder?: boolean };
/** Remove the lifted subtree and insert exactly one real layout placeholder. */
export function projectDirectoryDrag(rows: DirectoryRow[], sourceId?: string, target?: DirectoryDragTarget): DirectoryProjectedRow[] {
  const sourceIndex = rows.findIndex(row => row.item.id === sourceId);
  if (sourceIndex < 0) return rows;
  const source = rows[sourceIndex];
  let end = sourceIndex + 1; while (end < rows.length && rows[end].depth > source.depth) end++;
  const remaining = [...rows.slice(0, sourceIndex), ...rows.slice(end)];
  let insert = sourceIndex, depth = source.depth, parentId = source.item.parentId;
  if (target && target.id !== sourceId) {
    const index = remaining.findIndex(row => row.item.id === target.id);
    if (index >= 0 && remaining[index].item.knowledgeBaseId === source.item.knowledgeBaseId && (!target.inside || !remaining[index].item.documentId)) {
      insert = index; depth = remaining[index].depth; parentId = target.inside ? remaining[index].item.id : remaining[index].item.parentId;
      if (target.inside) { insert++; depth++; }
      else if (!target.before) { insert++; while (insert < remaining.length && remaining[insert].depth > depth) insert++; }
    }
  }
  const result: DirectoryProjectedRow[] = [...remaining];
  result.splice(insert, 0, { ...source, item: { ...source.item, parentId }, depth, placeholder: true });
  return result;
}

export function restoreDirectoryDrag(rows: DirectoryRow[], sourceId: string, target: DirectoryDragTarget): DirectoryProjectedRow[] {
  const index = rows.findIndex(row => row.item.id === sourceId); if (index < 0) return rows;
  let end = index + 1; while (end < rows.length && rows[end].depth > rows[index].depth) end++;
  return projectDirectoryDrag(rows, sourceId, target).flatMap(row => row.placeholder ? rows.slice(index, end).map((child, i) => ({ ...child, depth: child.depth + row.depth - rows[index].depth, ...(i === 0 ? { item: row.item } : {}) })) : [row]);
}
