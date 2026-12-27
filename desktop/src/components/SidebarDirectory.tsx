import { useMemo, useState } from "react"
import { flattenDirectory } from "@yumo/core/domain/directory.ts"
import { repo } from "../services/data"
import { useQuery } from "../services/hooks"
import { VirtualList } from "./VirtualList"
import { Icon } from "./Icon"

// A compact navigation view only. Reordering and management stay in Catalog.
export function SidebarDirectory({ libraryId, current, onOpen }: {
  libraryId: string
  current: string | null
  onOpen(id: string, libraryId: string): void
}) {
  const { data, error } = useQuery(() => repo.directory(libraryId), [libraryId])
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const rows = useMemo(() => flattenDirectory(data ?? [], expanded), [data, expanded])
  if (error) return <span className="side-empty">目录加载失败</span>
  if (!data) return null
  if (!rows.length) return <span className="side-empty">暂无笔记</span>
  return <VirtualList items={rows} id={({ item }) => item.id} height={37} padding={0} viewportOffset={510}
    row={({ item, depth, open }) => {
      const id = item.documentId
      return <button type="button" className="side-note" style={{ paddingLeft: 42 + Math.min(depth, 4) * 12 }}
        aria-current={id && id === current ? "page" : undefined}
        aria-expanded={id ? undefined : open}
        onClick={() => id ? onOpen(id, libraryId) : setExpanded(state => ({ ...state, [item.id]: !open }))}>
        <Icon name={id ? "file" : "chevron"} size={16}/>
        <span>{item.name || "无标题笔记"}</span>
      </button>
    }}/>
}
