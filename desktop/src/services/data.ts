import { create } from "zustand"
import { DocumentRepository } from "@yumo/core/storage/DocumentRepository.ts"
import { initializeDatabase } from "@yumo/core/storage/database.ts"
import { hashBytes } from "@yumo/sync-core/S3Provider.ts"
import type { ContentNode, Document } from "@yumo/core/domain/document.ts"
import { db, files, assetUrl, chooseFile } from "../platform/native"
export const repo = new DocumentRepository(db)
export const useDataVersion = create<{ version: number ; changed(): void }>(
  (set) => ({
    version: 0,
    changed: () => set((s) => ({ version: s.version + 1 })),
  }),
)
export const changed = () => useDataVersion.getState().changed()
export async function initialize() {
  await initializeDatabase(db)
  await repo.setPreference("lightBackground", "yuque")
}
export async function importImage() {
  const picked = await chooseFile(["png", "jpg", "jpeg", "webp", "gif"])
  if (!picked) return null
  const ext = picked.name.split(".").pop()!.toLowerCase()
  const mime = ext === "jpg" ? "image/jpeg" : `image/${ext}`
  const hash = hashBytes(picked.bytes)
  const existing = await db.getFirstAsync<{ id: string }>(
    "SELECT id FROM assets WHERE hash=?",
    hash,
  )
  const id = existing?.id ?? crypto.randomUUID()
  await files.writeAtomic(`assets/${hash}`, picked.bytes)
  await db.runAsync(
    "INSERT OR IGNORE INTO assets(id,hash,mime,size,relative_path,width,height,created_at) VALUES(?,?,?,?,?,NULL,NULL,?)",
    id,
    hash,
    mime,
    picked.bytes.length,
    `assets/${hash}`,
    Date.now(),
  )
  return { id, src: await assetUrl(`assets/${hash}`) }
}
export function assetIds(node: ContentNode): string[] {
  const ids = new Set<string>(),
    stack = [node]
  while (stack.length) {
    const n = stack.pop()!
    if (typeof n.attrs?.assetId === "string") ids.add(n.attrs.assetId)
    for (const c of n.content ?? []) stack.push(c)
  }
  return [...ids]
}
export async function resolveAssets(node: ContentNode) {
  const ids = assetIds(node)
  if (!ids.length) return {}
  const rows = await db.getAllAsync<{ id: string ; relative_path: string }>(
    "SELECT id,relative_path FROM assets WHERE id IN (SELECT value FROM json_each(?))",
    JSON.stringify(ids),
  )
  return Object.fromEntries(
    await Promise.all(
      rows.map(async (r) => [r.id, await assetUrl(r.relative_path)]),
    ),
  )
}
export function withAssetUrls(
  node: ContentNode,
  assets: Record<string, string>,
): ContentNode {
  let attrs = node.attrs
  let changed = false
  if (node.type === "image") {
    const src = assets[String(node.attrs?.assetId)] ?? ""
    if (node.attrs?.src !== src) {
      attrs = { ...node.attrs, src }
      changed = true
    }
  }
  let content = node.content
  if (node.content) {
    const next: ContentNode[] = []
    for (const child of node.content) next.push(withAssetUrls(child, assets))
    if (next.some((child, index) => child !== node.content![index])) {
      content = next
      changed = true
    }
  }
  return changed ? { ...node, attrs, content } : node
}
export function storedContent(node: ContentNode): ContentNode {
  let attrs = node.attrs
  let changed = false
  if (node.type === "image" && node.attrs && "src" in node.attrs) {
    attrs = { ...node.attrs }
    delete attrs.src
    changed = true
  }
  let content = node.content
  if (node.content) {
    const next: ContentNode[] = []
    for (const child of node.content) next.push(storedContent(child))
    if (next.some((child, index) => child !== node.content![index])) {
      content = next
      changed = true
    }
  }
  return changed ? { ...node, attrs, content } : node
}
const pending = new Set<() => Promise<void>>()
export function registerFlush(flush: () => Promise<void>) {
  pending.add(flush)
  return () => {
    pending.delete(flush)
  }
}
export async function flushAll() {
  for (const flush of pending) await flush()
}
let edits = 0
export const isEditing = () => edits > 0
export function beginEditing() {
  edits++
  return () => {
    edits--
    if (!edits) window.dispatchEvent(new Event("yumo-editing-ended"))
  }
}
export { documentDate, documentDay } from "./documentDate"
export async function saveDraft(
  doc: Document,
  title: string,
  node: ContentNode,
) {
  const content = { ...doc.content, payload: storedContent(node) }
  await repo.save(doc.id, doc.revision, title, content)
  return {
    ...doc,
    title,
    content,
    revision: doc.revision + 1,
    updatedAt: Date.now(),
  }
}
