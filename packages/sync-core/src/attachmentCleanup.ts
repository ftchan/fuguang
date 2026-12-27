import type { DatabasePort } from "@yumo/core/ports.ts"
import { partMime } from "./attachments"
// Include trash, previous revisions, published copies, staged sync and editor drafts.
// Match even unknown JSON structures conservatively. Only reclaim framed file parts.
export async function databasePartReferences(tx: DatabasePort) {
  const used = new Set<string>()
  const record = (text: string) => {
    for (const hash of text.match(/[a-f0-9]{64}/g) ?? []) used.add(hash)
  }
  for (const table of [
    "document_contents",
    "published_documents",
    "revisions",
    "editor_drafts",
    "sync_pending",
  ]) {
    const column =
      table === "editor_drafts" ? "content" : table === "sync_pending" ? "entities" : "envelope"
    let last = 0
    for (;;) {
      const rows = await tx.getAllAsync<{ n: number; body: string }>(
        `SELECT rowid n,${column} body FROM ${table} WHERE rowid>? ORDER BY rowid LIMIT 32`,
        last,
      )
      for (const row of rows) {
        record(row.body)
        last = row.n
      }
      if (rows.length < 32) break
    }
  }

  return used
}

export async function detachUnusedParts(
  db: DatabasePort,
  before: Set<string>,
  references = databasePartReferences,
  busy: (key: string) => boolean = () => false,
) {
  const removed: string[] = []
  if (!before.size) return removed
  await db.withExclusiveTransactionAsync(async (tx) => {
    const used = await references(tx)
    for (const row of await tx.getAllAsync<{ hash: string }>(
      "SELECT hash FROM assets WHERE mime=?",
      partMime,
    )) {
      if (!before.has(row.hash) || used.has(row.hash) || busy(row.hash) || !/^[a-f0-9]{64}$/.test(row.hash))
        continue
      await tx.runAsync("DELETE FROM assets WHERE hash=? AND mime=?", row.hash, partMime)
      removed.push(row.hash)
    }
  })
  return removed
}
