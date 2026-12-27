import { flattenDirectory } from "../../../packages/core/src/domain/directory"
import type { DirectoryEntry } from "../../../packages/core/src/domain/document"

// Follow the catalog's pinned and nested order independently of collapsed folders.
export function firstDirectoryNote(entries: DirectoryEntry[]) {
  const expanded: Record<string, boolean> = {}
  for (const entry of entries) if (!entry.documentId) expanded[entry.id] = true
  return flattenDirectory(entries, expanded).find(row => row.item.documentId)?.item.documentId ?? null
}
