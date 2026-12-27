import { useLayoutEffect, useRef, useState } from "react"
import type { Document } from "@yumo/core/domain/document.ts"
import type {
  DocumentCursor,
  NoteActivity,
  NoteActivityItem,
  DocumentListOptions,
} from "@yumo/core/storage/DocumentRepository.ts"
import { repo, useDataVersion } from "./data"
export function useDocuments(options: DocumentListOptions, enabled = true) {
  return usePages<Document>(JSON.stringify(options), enabled, cursor => repo.page(options, cursor))
}

export function useNoteActivity(activity: NoteActivity, libraryId: string | undefined, viewsRevision: number, enabled: boolean) {
  const scope = JSON.stringify([activity, libraryId, activity === "viewed" ? viewsRevision : 0])
  return usePages<NoteActivityItem>(scope, enabled, cursor => repo.noteActivityPage(activity, libraryId, cursor))
}

function usePages<T>(scope: string, enabled: boolean, load: (cursor?: DocumentCursor) => Promise<{items: T[]; nextCursor?: DocumentCursor}>) {
  const version = useDataVersion((s) => s.version),
    generation = useRef(0),
    busy = useRef(false)
  // Never paint a previous library or tab under the new selection.
  const [items, setItems] = useState<T[]>([]),
    [cursor, setCursor] = useState<DocumentCursor>(),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false)
  useLayoutEffect(() => {
    const gen = ++generation.current
    setItems([])
    setCursor(undefined)
    setError("")
    busy.current = false
    setLoading(enabled)
    if (!enabled) return
    load()
      .then(
        (page) => {
          if (gen === generation.current) {
            setItems(page.items)
            setCursor(page.nextCursor)
          }
        },
        (e) => {
          if (gen === generation.current) setError(String(e))
        },
      )
      .finally(() => {
        if (gen === generation.current) setLoading(false)
      })
    return () => {
      generation.current++
    }
  }, [scope, version, enabled])
  const more = async () => {
    if (!cursor || busy.current || !enabled) return
    busy.current = true
    const gen = generation.current
    try {
      setError("")
      const page = await load(cursor)
      if (gen === generation.current) {
        setItems((rows) => [...rows, ...page.items])
        setCursor(page.nextCursor)
      }
    } catch (e) {
      if (gen === generation.current) setError(String(e))
    } finally {
      if (gen === generation.current) busy.current = false
    }
  }
  return { items, more, hasMore: !!cursor, error, loading }
}
