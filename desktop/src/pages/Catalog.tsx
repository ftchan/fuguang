import {Button as HeroButton, Tooltip} from '@heroui/react'
import { LibraryMark } from "../components/LibraryMark"
import {LibraryDropdown,LibraryMenuIcon} from '../components/LibraryDropdown'
import {ModalPresence} from '../components/ModalPresence'
import {LibraryCoverDialog} from "../components/LibraryCoverDialog"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react"
import { flattenDirectory } from "@yumo/core/domain/directory.ts"
import type {
  KnowledgeBase,
  DirectoryEntry,
  Document,
} from "@yumo/core/domain/document.ts"
import { repo, changed, flushAll } from "../services/data"
import { useQuery } from "../services/hooks"
import { Action, Icon, Sheet, EmptyState } from "../components/Design"
import { DelayedStatus } from "../components/DelayedStatus"
import { RichDocument, type PreparedDocument } from "../components/RichDocument"
import { createDirectoryDragPreview } from "../components/directoryDragPreview"
import { VirtualList } from "../components/VirtualList"
const minDirectoryWidth = 220
const clampDirectoryWidth = (width: number, max: number) =>
  Math.min(max, Math.max(minDirectoryWidth, Math.round(width)))

export function Catalog({
  directoryState,
  revealRequest,
  onOpenNote,
  onSession,
  initialManage = false,
  documentId,
  editing,
  request,
  prepared,
  library,
  onBack,
  onMore,
  notify,
  onDeleted,
}: {
  revealRequest: number
  directoryState: Map<string, Record<string, boolean>>
  onOpenNote(id: string, editing?: boolean): void
  onSession(id: string | null, editing: boolean, title?: string): void
  initialManage?: boolean
  documentId: string | null
  editing: boolean
  request: number
  prepared?: PreparedDocument
  library: KnowledgeBase
  onBack(): void
  onMore(id: string, anchor?: HTMLElement, document?: Document): void
  notify(s: string, undo?: () => Promise<void>): void
  onDeleted(): void
}) {
  const widthKey = `shiye-${library.id}-directory-width`
  const [directoryWidth, setDirectoryWidth] = useState<number | null>(() => {
    const saved = localStorage.getItem(widthKey)
    const width = saved === null ? NaN : Number(saved)
    return Number.isFinite(width) ? clampDirectoryWidth(width, 280) : null
  })
  const [directoryMax, setDirectoryMax] = useState(280)
  const [resizingDirectory, setResizingDirectory] = useState(false)
  const directoryResize = useRef<{x:number; width:number; saved:number | null} | null>(null)
  useLayoutEffect(() => {
    const measure = () => setDirectoryMax(parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--library-directory-width")) || 280)
    measure(); window.addEventListener("resize", measure)
    return () => window.removeEventListener("resize", measure)
  }, [])
  useEffect(() => {
    if (directoryWidth !== null && !resizingDirectory)
      localStorage.setItem(widthKey, String(directoryWidth))
  }, [widthKey, directoryWidth, resizingDirectory])
  const shownDirectoryWidth = clampDirectoryWidth(directoryWidth ?? directoryMax, directoryMax)
  useLayoutEffect(() => {
    const style = document.body.style
    const previous = style.getPropertyValue("--active-directory-width")
    style.setProperty("--active-directory-width", `${shownDirectoryWidth}px`)
    return () => {if (previous) style.setProperty("--active-directory-width", previous); else style.removeProperty("--active-directory-width")}
  }, [shownDirectoryWidth])
  const cancelDirectoryResize = () => {
    if (directoryResize.current) setDirectoryWidth(directoryResize.current.saved)
    directoryResize.current = null; setResizingDirectory(false)
  }
  const dragCleanup = useRef<(() => void) | null>(null)
  const directoryRef = useRef<HTMLElement>(null)
  const dropRects = useRef<Map<string, DOMRect> | null>(null)
  const animations = useRef<Animation[]>([])
  const [dropTarget, setDropTarget] = useState<{id: string; position: "before" | "after" | "inside"} | null>(null)
  const manageTrigger = useRef<HTMLButtonElement>(null)
  const [deletion, setDeletion] = useState<{ code: string; input: string } | null>(null)
  const [menuKind, setMenuKind] = useState<"settings" | "create">("settings")
  const [menuAnchor,setMenuAnchor] = useState<HTMLElement|null>(null)
  const [nodeAnchor,setNodeAnchor] = useState<HTMLElement|null>(null)
  const [nodeMenuOpen,setNodeMenuOpen] = useState(false)
  useEffect(() => {
    if (initialManage && manageTrigger.current) {
      setMenuKind("settings")
      setMenuAnchor(manageTrigger.current)
      setMenu(true)
    }
  }, [initialManage])
  const query = useQuery(() => repo.directory(library.id), [library.id])
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => directoryState.get(library.id) ?? {}),
    [menu, setMenu] = useState(initialManage),
    [node, setNode] = useState<DirectoryEntry | null>(null),
    [form, setForm] = useState<"info" | "group" | "cover" | "delete" | null>(
      null,
    ),
    [name, setName] = useState(""),
    [desc, setDesc] = useState(""),
    [parent, setParent] = useState<string | null>(null),
    [drag, setDrag] = useState<string | null>(null),
    [busy, setBusy] = useState(false)
  useEffect(() => { directoryState.set(library.id, expanded) }, [directoryState, library.id, expanded])
  const rows = useMemo(
    () => flattenDirectory(query.data ?? [], expanded),
    [query.data, expanded],
  )
  useLayoutEffect(() => {
    const previous = dropRects.current
    if (!previous) return
    dropRects.current = null
    animations.current.forEach(animation => animation.cancel())
    animations.current = []
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    directoryRef.current?.querySelectorAll<HTMLElement>("[data-directory-id]").forEach(element => {
      const before = previous.get(element.dataset.directoryId!)
      if (!before) return
      const after = element.getBoundingClientRect()
      const x = before.left - after.left, y = before.top - after.top
      if (x || y) animations.current.push(element.animate([
        { transform: `translate(${x}px, ${y}px)` }, { transform: "translate(0, 0)" },
      ], { duration: 220, easing: "cubic-bezier(.2,.8,.2,1)" }))
    })
  }, [rows])
  useEffect(() => () => { dragCleanup.current?.(); animations.current.forEach(animation => animation.cancel()) }, [])
  // The workspace owns the current document. Only an empty library tab may
  // select the first entry. A missing document is reconciled by the workspace.
  const active = documentId ?? query.data?.find(entry => entry.documentId)?.documentId ?? null
  const selected = active ? query.data?.find(entry => entry.documentId === active) : undefined
  const creatingNote = useRef(false)
  useLayoutEffect(() => {
    if (selected) onSession(active, editing, selected.name)
  }, [selected, active, editing, onSession])
  const setEditing = (value: boolean) => onSession(active, value, selected?.name)
  const onCreate = async (parent?: string) => {
    if (creatingNote.current) return
    creatingNote.current = true
    try {
      await flushAll()
      const id = await repo.create("note", library.id)
      if (parent) await repo.moveDocument(id, library.id, parent)
      onOpenNote(id, true)
    } catch (error) { notify(String(error)) }
    finally { creatingNote.current = false; changed() }
  }
  const revealedDocument = useRef<{ id: string; request: number } | null>(null)
  useLayoutEffect(()=>{
    if (!active || (revealedDocument.current?.id === active && revealedDocument.current.request === revealRequest) || !query.data) return
    const entries=query.data
    const entry=entries.find(item=>item.documentId===active)
    if(!entry)return
    revealedDocument.current = { id: active, request: revealRequest }
    const parents:Record<string,boolean>={}
    let parentId=entry.parentId
    while(parentId && !parents[parentId]){
      parents[parentId]=true
      parentId=entries.find(item=>item.id===parentId)?.parentId??null
    }
    if (Object.keys(parents).length) setExpanded(current=>({...current,...parents}))
  },[query.data,active,revealRequest])
  const breadcrumb = useMemo(() => {
    const entries = query.data ?? []
    const byId = new Map(entries.map(entry => [entry.id, entry]))
    const names: string[] = []
    let parentId = entries.find(entry => entry.documentId === active)?.parentId
    const seen = new Set<string>()
    while (parentId && !seen.has(parentId)) {
      seen.add(parentId)
      const entry = byId.get(parentId)
      if (!entry) break
      names.unshift(entry.name)
      parentId = entry.parentId
    }
    return !names.length ? [] : [library.name, ...names]
  }, [query.data, active, library.name])
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
      changed()
    } catch (e) {
      notify(String(e))
    } finally {
      setBusy(false)
    }
  }
  const startDirectoryDrag = (event: ReactPointerEvent<HTMLDivElement>, source: DirectoryEntry) => {
    if (event.button !== 0 || busy || (event.target as HTMLElement).closest(".tree-more")) return
    dragCleanup.current?.()
    const row = event.currentTarget, startX = event.clientX, startY = event.clientY
    const rect = row.getBoundingClientRect()
    let lifted = false, ghost: HTMLElement | null = null
    let scrollFrame = 0, lastPointer: PointerEvent | null = null
    const viewport = row.closest<HTMLElement>('[data-slot="scroll-area-viewport"]')
    const autoScroll = () => {
      if (!lifted || !lastPointer || !viewport) return
      const bounds = viewport.getBoundingClientRect()
      if (lastPointer.clientX >= bounds.left && lastPointer.clientX <= bounds.right) {
        const y = lastPointer.clientY
        const delta = y < bounds.top + 28 ? -8 : y > bounds.bottom - 28 ? 8 : 0
        const before = viewport.scrollTop
        viewport.scrollTop += delta
        if (before !== viewport.scrollTop) move(lastPointer)
      }
      scrollFrame = requestAnimationFrame(autoScroll)
    }
    let target: {id: string; position: "before" | "after" | "inside"} | null = null
    const move = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      if (!lifted && Math.hypot(e.clientX - startX, e.clientY - startY) < 6) return
      e.preventDefault()
      lastPointer = e
      if (!lifted) {
        lifted = true
        animations.current.forEach(animation => animation.cancel())
        setDrag(source.id)
        scrollFrame = requestAnimationFrame(autoScroll)
        ghost = createDirectoryDragPreview(row, source.name || "无标题笔记")
        Object.assign(ghost.style, {position:"fixed", width:`${rect.width}px`, height:`${rect.height}px`, margin:"0", left:"0", top:"0"})
        document.body.append(ghost)
        document.body.classList.add("directory-pointer-dragging")
      }
      if (ghost) ghost.style.transform = `translate(${e.clientX - startX + rect.left}px, ${e.clientY - startY + rect.top}px)`
      let hit = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-directory-id]")
      // Include the blank strip above the first row; it is outside the scroll viewport.
      const first = directoryRef.current?.querySelector<HTMLElement>("[data-directory-id]")
      const firstBounds = first?.getBoundingClientRect()
      const viewportBounds = viewport?.getBoundingClientRect()
      if (first && firstBounds && viewportBounds && viewport && viewport.scrollTop <= 1
        && first.dataset.directoryId === rows[0]?.item.id
        && e.clientX >= viewportBounds.left && e.clientX <= viewportBounds.right
        && e.clientY >= firstBounds.top - 24 && e.clientY < firstBounds.top) hit = first
      let entry = query.data?.find(entry => entry.id === hit?.dataset.directoryId)
      let valid = !!entry && !!hit && !!directoryRef.current?.contains(hit)
      const seen = new Set<string>()
      let ancestor = entry
      while (ancestor && valid) {
        if (ancestor.id === source.id || seen.has(ancestor.id)) {valid = false; break}
        seen.add(ancestor.id)
        ancestor = query.data?.find(entry => entry.id === ancestor?.parentId)
      }
      if (valid && hit && entry) {
        const bounds = hit.getBoundingClientRect(), ratio = (e.clientY - bounds.top) / bounds.height
        target = {id:entry.id, position: !entry.documentId && ratio > .25 && ratio < .75 ? "inside" : ratio < .5 ? "before" : "after"}
      } else target = null
      const next = target
      setDropTarget(previous => previous?.id === next?.id && previous?.position === next?.position ? previous : next)
    }
    const suppressClick = (e: MouseEvent) => {e.preventDefault(); e.stopPropagation()}
    const cleanup = () => {
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", finish)
      window.removeEventListener("pointercancel", cancel)
      window.removeEventListener("keydown", key)
      window.removeEventListener("blur", cancel)
      cancelAnimationFrame(scrollFrame)
      ghost?.remove()
      document.body.classList.remove("directory-pointer-dragging")
      setDrag(null); setDropTarget(null)
      if (lifted) {
        window.addEventListener("click", suppressClick, true)
        setTimeout(() => window.removeEventListener("click", suppressClick, true), 0)
      }
      dragCleanup.current = null
    }
    const cancel = () => cleanup()
    const key = (e: KeyboardEvent) => {if (e.key === "Escape") {e.preventDefault();cleanup()}}
    const finish = (e: PointerEvent) => {
      if (e.pointerId !== event.pointerId) return
      if (lifted) move(e)
      const destination = target
      if (lifted && destination) {
        dropRects.current = new Map(Array.from(directoryRef.current?.querySelectorAll<HTMLElement>("[data-directory-id]") ?? [], element => [element.dataset.directoryId!, element.getBoundingClientRect()]))
        // The lifted row starts its landing animation at the pointer preview.
        if (ghost) dropRects.current.set(source.id, ghost.getBoundingClientRect())
        void run(async () => {
          try { await repo.moveDirectoryEntry(source.id, destination.id, destination.position === "before", undefined, destination.position === "inside") }
          catch (error) {dropRects.current = null; throw error}
        })
      }
      cleanup()
    }
    window.addEventListener("pointermove", move, {passive:false})
    window.addEventListener("pointerup", finish)
    window.addEventListener("pointercancel", cancel)
    window.addEventListener("keydown", key)
    window.addEventListener("blur", cancel)
    dragCleanup.current = cleanup
  }
  const addGroup = (id: string | null) => {
    setParent(id)
    setName("")
    setForm("group")
    setMenu(false)
    setNode(null)
    setNodeMenuOpen(false)
  }
  const toggleMenu = (kind: "create" | "settings", anchor: EventTarget) => {
    if (!(anchor instanceof HTMLElement)) return
    setMenuKind(kind)
    setNodeMenuOpen(false)
    setNode(null)
    setMenuAnchor(anchor)
    setMenu(!(menu && menuKind === kind))
  }
  return (
    <main className={`library-workspace ${resizingDirectory ? "resizing-directory" : ""}`} style={{"--library-directory-width": `${shownDirectoryWidth}px`} as CSSProperties}>
      <aside ref={directoryRef} className={`library-directory ${drag ? "directory-dragging" : ""}`}>
      <header className="directory-header">
        <span className="directory-cover" aria-hidden="true">
          <LibraryMark id={library.id} cover={library.cover} size={20}/>
        </span>
        <h1 title={library.name}>{library.name}</h1>
        <div className="directory-actions" role="group" aria-label="知识库操作">
          <Tooltip delay={300}>
            <HeroButton isIconOnly className="directory-add" variant="ghost" size="sm" aria-label="添加目录项"
              aria-haspopup="menu" aria-expanded={menu && menuKind === "create"}
              onClick={event => toggleMenu("create", event.currentTarget)}>
              <Icon name="plus" size={16}/>
            </HeroButton>
            <Tooltip.Content>添加目录项</Tooltip.Content>
          </Tooltip>
          <Tooltip delay={300}>
            <HeroButton isIconOnly ref={manageTrigger} className="directory-settings" variant="ghost" size="sm" aria-label="知识库设置"
              aria-haspopup="menu" aria-expanded={menu && menuKind === "settings"}
              onClick={event => toggleMenu("settings", event.currentTarget)}>
              <Icon name="more" size={17}/>
            </HeroButton>
            <Tooltip.Content>知识库设置</Tooltip.Content>
          </Tooltip>
        </div>
      </header>
      <div className="library-layout">
        <section className="catalog-section">
          {query.error && <p className="inline-error">{query.error}</p>}
          {rows.length ? (
            <VirtualList
              items={rows}
              revealIndex={active ? rows.findIndex(row => row.item.documentId === active) : -1}
              revealRequest={revealRequest}
              id={(r) => r.item.id}
              height={38}
              viewportOffset={132}
              gap={2}
              padding={0}
              row={({ item, depth, open }, index) => (
                <div className={index > 0 && depth === 0 && !item.documentId ? "directory-group-start" : undefined}>
                <div
                  className={`directory-row ${item.documentId ? "document-row" : "group-row"} ${item.documentId===active ? "selected" : ""} ${drag === item.id ? "directory-drag-source" : ""} ${dropTarget?.id === item.id ? `directory-drop-${dropTarget.position}` : ""}`}
                  data-directory-id={item.id}
                  onPointerDownCapture={event => startDirectoryDrag(event, item)}
                  style={{ marginLeft: Math.min(depth, 20) * 20 }}
                >
                  {!item.documentId && <Action
                    className={`tree-leading ${open ? "open" : ""}`}
                    aria-expanded={open}
                    label={open ? "折叠节点" : "展开节点"}
                    onClick={() => setExpanded({ ...expanded, [item.id]: !open })}
                  >
                    <Icon name="chevron" size={12} />
                  </Action>}
                  <Action
                    className="tree-copy"
                    onClick={() =>
                      item.documentId
                        ? void onOpenNote(item.documentId)
                        : setExpanded({ ...expanded, [item.id]: !open })
                    }
                  >
                    <strong>{item.name || "无标题笔记"}</strong>
                  </Action>
                  {item.pinned && (
                    <span className="directory-pin" title="已置顶" aria-label="已置顶">
                      <Icon name="pin" size={12} />
                    </span>
                  )}
                  <Action
                    className="tree-more"
                    label="节点操作"
                    aria-haspopup="menu"
                    aria-expanded={nodeMenuOpen && node?.id===item.id}
                    onClick={event => {setMenu(false);setNode(item);setNodeAnchor(event.currentTarget);setNodeMenuOpen(true)}}
                  >
                    <Icon name="more" size={14} />
                  </Action>
                </div>
                </div>
              )}
            />
          ) : query.loading ? <DelayedStatus className="inline-status">正在加载…</DelayedStatus> : query.error ? null : (
            <EmptyState
              icon="folder"
              title="知识库还是空的"
            />
          )}
        </section>
      </div>
      </aside>
      <div className="directory-resize-handle" role="separator" aria-label={`调整${library.name}目录宽度`} aria-orientation="vertical" aria-valuemin={Math.min(minDirectoryWidth, directoryMax)} aria-valuemax={directoryMax} aria-valuenow={shownDirectoryWidth} tabIndex={0}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.focus()
          directoryResize.current = {x:event.clientX,width:shownDirectoryWidth,saved:directoryWidth}
          event.currentTarget.setPointerCapture(event.pointerId); setResizingDirectory(true)
        }}
        onPointerMove={event => {const drag = directoryResize.current; if (drag) setDirectoryWidth(clampDirectoryWidth(drag.width + event.clientX - drag.x, directoryMax))}}
        onPointerUp={event => {directoryResize.current = null;setResizingDirectory(false);if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId)}}
        onPointerCancel={cancelDirectoryResize} onLostPointerCapture={cancelDirectoryResize}
        onKeyDown={event => {
          if(event.key === "Escape") {event.preventDefault();cancelDirectoryResize();return}
          if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return
          event.preventDefault()
          const width = event.key === "Home" ? minDirectoryWidth : event.key === "End" ? directoryMax
            : shownDirectoryWidth + (event.key === "ArrowLeft" ? -10 : 10)
          setDirectoryWidth(clampDirectoryWidth(width, directoryMax))
        }}
      />
      <section className="library-document" key={`${active}:${request}`}>
        {active ? (
          <RichDocument prepared={prepared} breadcrumb={breadcrumb} id={active} editing={editing}
            onBack={() => void run(async () => {
              await flushAll()
              if (editing) setEditing(false)
              else onBack()
            })}
            onEdit={() => setEditing(true)}
            onMore={(anchor, document) => onMore(active, anchor, document)}
            notify={notify}
          />
        ) : query.data && <p className="library-empty-note">暂无笔记</p>}
      </section>
      <ModalPresence>{menu && menuAnchor && (
        <LibraryDropdown
          anchor={menuAnchor}
          title={menuKind === "settings" ? "知识库设置" : "新增知识库内容"}
          onClose={() => setMenu(false)}
        >
          <div className="sheet-actions">
            {menuKind === "settings" ? <>
              <Action role="menuitem" className="library-menu-action" onClick={() => {setName(library.name);setDesc(library.description);setForm("info");setMenu(false)}}><LibraryMenuIcon name="edit"/>名称与简介</Action>
              <Action role="menuitem" className="library-menu-action" onClick={() => {setForm("cover");setMenu(false)}}><LibraryMenuIcon name="image"/>更换封面</Action>
              <Action role="menuitem" className="library-menu-action" onClick={() => {setMenu(false);void run(() => repo.setLibraryPinned(library.id, !library.pinned))}}><LibraryMenuIcon name="pin"/>{library.pinned ? "取消置顶" : "置顶"}</Action>
              <div className="menu-divider"/>
              <Action role="menuitem" className="library-menu-action danger" onClick={() => {
                setMenu(false)
                const random = crypto.getRandomValues(new Uint32Array(1))[0]
                setDeletion({ code: String(100000 + random % 900000), input: "" })
              }}><LibraryMenuIcon name="trash"/>删除知识库</Action>
            </> : <>
            <Action role="menuitem" tabIndex={-1}
              className="library-menu-action"
              onClick={() => {
                setMenu(false)
                onCreate()
              }}
            >
              <LibraryMenuIcon name="file"/>新建笔记
            </Action>
            <Action role="menuitem" tabIndex={-1}
              className="library-menu-action"
              onClick={() => addGroup(null)}
            >
              <LibraryMenuIcon name="folder"/>新建节点
            </Action>
            </>}
          </div>
        </LibraryDropdown>
      )}</ModalPresence>
      <ModalPresence>{node && nodeAnchor && nodeMenuOpen && (
        <LibraryDropdown
          anchor={nodeAnchor}
          title={node.name || "节点操作"}
          onClose={() => setNodeMenuOpen(false)}
        >
          <div className="sheet-actions">
            {!node.documentId && (
              <>
                <Action role="menuitem" tabIndex={-1}
                  className="library-menu-action"
                  onClick={() => {
                    onCreate(node.id)
                    setNode(null)
                  }}
                >
                  <LibraryMenuIcon name="file"/>在此新建笔记
                </Action>
                <Action role="menuitem" tabIndex={-1}
                  className="library-menu-action"
                  onClick={() => addGroup(node.id)}
                >
                  <LibraryMenuIcon name="folder"/>新建子节点
                </Action>
              </>
            )}
            <Action role="menuitem" tabIndex={-1}
              className="library-menu-action"
              onClick={() => {
                const target = node
                const nextPinned = !target.pinned
                setNodeMenuOpen(false)
                setNode(null)
                void run(async () => {
                  await repo.setDirectoryEntryPinned(target.id, nextPinned)
                  notify(nextPinned ? "已置顶" : "已取消置顶")
                })
              }}
            >
              <LibraryMenuIcon name="pin"/>{node.pinned ? "取消置顶" : "置顶"}
            </Action>
            <Action role="menuitem" tabIndex={-1}
              className="library-menu-action"
              onClick={() => {
                setName(node.name)
                setForm("group")
                setNodeMenuOpen(false)
                setParent(node.id)
              }}
            >
              <LibraryMenuIcon name="edit"/>重命名
            </Action>
            <div className="library-menu-divider"/>
            <Action role="menuitem" tabIndex={-1}
              className="library-menu-action danger"
              onClick={() => {
                setNodeMenuOpen(false)
                setForm("delete")
              }}
            >
              <LibraryMenuIcon name="trash"/>删除{node.documentId ? "笔记" : "节点"}
            </Action>
          </div>
        </LibraryDropdown>
      )}</ModalPresence>
      <ModalPresence>{form === "cover" && <LibraryCoverDialog inbox={library.id === "inbox"} name={library.name} value={library.cover} onClose={()=>setForm(null)} notify={notify} onChange={async value=>{await repo.updateLibraryCover(library.id,value);changed()}}/> }</ModalPresence>
      <ModalPresence>{deletion && (
        <Sheet title="删除知识库" kind="danger" closing={false} busy={busy}
          onClose={() => setDeletion(null)}
          submit={
            <Action className="primary-wide" disabled={busy || deletion.input !== deletion.code}
              onClick={() => {
                if (deletion.input !== deletion.code) return
                void run(async () => {
                  await flushAll()
                  await repo.trashLibrary(library.id)
                  setDeletion(null)
                  onDeleted()
                })
              }}>
              移入回收站
            </Action>
          }>
          <div className="library-delete-confirm">
            <p>知识库“{library.name}”{library.count > 0 && `及其中的 ${library.count} 篇笔记`}将移入回收站，可一起恢复。</p>
            <Label className="field-label">
              <span>请输入安全码 <strong>{deletion.code}</strong> 确认删除</span>
              <Input className="field-input" aria-label="安全码" inputMode="numeric" autoComplete="off"
                placeholder="输入 6 位安全码" disabled={busy} value={deletion.input}
                aria-invalid={deletion.input.length >= 6 && deletion.input !== deletion.code}
                onChange={event => setDeletion({ ...deletion, input: event.target.value })}/>
            </Label>
            {deletion.input.length >= 6 && deletion.input !== deletion.code && <small role="alert">安全码不正确，请重新输入</small>}
          </div>
        </Sheet>
      )}</ModalPresence>
      <ModalPresence>{form && form !== "cover" && (
        <Sheet busy={busy} kind={form === "delete" ? "danger" : "default"}
          submit={
            form === "delete" ? (
              <Action
                className="primary-wide"
                disabled={busy || !node}
                onClick={() =>
                  void run(async () => {
                    if (!node) return
                    await flushAll()
                    const id = node.documentId
                    if (id) {
                      await repo.trashDocument(id)
                      notify("已删除笔记", () => repo.restoreDocument(id))
                    } else await repo.removeGroup(node.id)
                    setNode(null)
                    setForm(null)
                  })
                }
              >
                删除
              </Action>
            ) : (
              <Action
                className="primary-wide"
                disabled={busy || !name.trim()}
                onClick={() =>
                  void run(async () => {
                    if (form === "info")
                      await repo.putLibrary(
                        name,
                        desc,
                        library.cover,
                        library.id,
                      )
                    else if (node?.documentId) {
                      await flushAll()
                      const document = await repo.get(node.documentId)
                      if (!document) throw new Error("笔记不存在")
                      if (document.title !== name.trim()) await repo.save(document.id, document.revision, name.trim(), document.content)
                      if (active === node.documentId) setEditing(false)
                    }
                    else if (node) await repo.renameGroup(node.id, name.trim())
                    else await repo.createGroup(library.id, name, parent)
                    if (form === "group" && node) notify("重命名成功")
                    setForm(null)
                    setNode(null)
                  })
                }
              >
                保存
              </Action>
            )
          }
          title={
            {
              info: "知识库信息",
              group: node ? (node.documentId ? "重命名笔记" : "重命名节点") : "新建节点",
              cover: "更换封面",
              delete: "确认删除",
            }[form]
          }
          closing={false}
          onClose={() => {setForm(null);setNode(null)}}
        >
          {(form === "info" || form === "group") && (
            <>
              <Label className="field-label">
                名称
                <Input
                  className="field-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </Label>
              {form === "info" && (
                <Label className="field-label">
                  简介
                  <Input
                    className="field-input"
                    value={desc}
                    onChange={(e) => setDesc(e.target.value)}
                  />
                </Label>
              )}
            </>
          )}
          {form === "delete" && (
            <>
              <p>
                {node && !node.documentId
                  ? "删除节点后，其子项移至上一级。"
                  : "删除后可在回收站恢复。"}
              </p>

            </>
          )}
        </Sheet>
      )}</ModalPresence>
    </main>
  )
}
