import { createPortal } from "react-dom"
import { editorShortcut, shortcutLabel } from "../services/shortcuts"
import {RichBlockTools} from './RichBlockTools'
import { DocumentTab } from "./DocumentTab"
import { MemoTags } from "./MemoTags"
import { editorWordCount } from "./editorWordCount"
import { createSaveStatus, saveMessages } from "./saveStatus"
import { TextFormatTools } from "./TextFormatTools"
import {Breadcrumbs,Button as HeroButton} from '@heroui/react'
import { extensions, noteExtensions } from "./editorExtensions"
export { extensions } from "./editorExtensions"
import {ModalPresence} from './ModalPresence'
import { Separator } from "./ui/separator"
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from "./ui/tooltip"
import { Input } from "@/components/ui/input"
import { openInternal, pendingAddress, clearPendingAddress } from '../services/knowledge';
import { mountNoteOutline } from "./noteOutline"
import { setKnowledgeContext, jumpToBlock } from '@yumo/editor-core/knowledge.ts';
import '@yumo/editor-core/blockControls.css';
import { useEditorPreferences } from "../services/preferences"
import { useContext, useLayoutEffect, useEffect, useMemo, useRef, useState } from "react"
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
} from "@tiptap/react"
import { applyTextFormat } from "./textFormat"
import { executeEditorCommand, executeToolbarCommand, handleToolbarScroll, keepToolbarSelection } from "./editorCommands"
import { optimizeReaderText } from "@yumo/editor-core/readerRendering.ts"
import {
  canEdit,
  extractText,
  type Document,
  type ContentNode,
} from "@yumo/core/domain/document.ts"
import { openUrl } from "@tauri-apps/plugin-opener"
import {
  repo,
  resolveAssets,
  withAssetUrls,
  saveDraft,
  documentDay,
  registerFlush,
  beginEditing,
  changed,
  importImage,
} from "../services/data"
import { DelayedStatus } from "./DelayedStatus"
import { useQuery } from "../services/hooks"
import {
  Action,
  Icon,
  Sheet,
  MemoTagEditor,
  toolGroups,
  type EditorTool,
  type IconName,
} from "./Design"
import { NoteToolbar, alignments, alignmentActive } from "./NoteToolbar"

const tableGroups = [
  ["行与列", [
    ["上方插入行", "addRowBefore", "rowBefore"], ["下方插入行", "addRow", "rowAfter"],
    ["左侧插入列", "addColumnBefore", "colBefore"], ["右侧插入列", "addColumn", "colAfter"],
  ]],
  ["单元格与表格", [
    ["合并单元格", "mergeCells", "mergeCells"], ["拆分单元格", "splitCell", "splitCell"],
    ["切换表头", "header", "headerRow"], ["表格后继续编辑", "afterTable", "afterTable"],
  ]],
  ["删除", [
    ["删除行", "deleteRow", "trash"], ["删除列", "deleteColumn", "trash"], ["删除表格", "deleteTable", "trash"],
  ]],
] as const

const commands: Record<string, string> = {
  h1: "heading",
  h2: "heading",
  bold: "bold",
  italic: "italic",
  strike: "strike",
  bullets: "bulletList",
  numbers: "orderedList",
  todo: "taskList",
  quote: "blockquote",
  code: "codeBlock",
  divider: "divider",
  table: "table",
  undo: "undo",
  redo: "redo",
}
export async function prepareDocument(doc: Document, editing: boolean) {
  const published = editing ? null : await repo.published(doc.id)
  const shown = published ? { ...doc, ...published } : doc
  const [assets, appearance] = await Promise.all([
    resolveAssets(shown.content.payload),
    repo.preference("appearance", { readerFont: "standard", readerLine: "comfortable" }),
  ])
  return { doc: shown, assets, appearance }
}

export type PreparedDocument = {
  data: Awaited<ReturnType<typeof prepareDocument>>
  editing: boolean
  version: number
}

export function RichDocument({
  prepared,
  id,
  editing,
  onBack,
  onEdit,
  onMore,
  notify,
  compact = false,
  modal = false,
  breadcrumb,
}: {
  prepared?: PreparedDocument
  id: string
  editing: boolean
  onBack(): void
  onEdit(): void
  onMore(anchor?: HTMLElement, document?: Document): void
  notify(message: string): void
  compact?: boolean
  modal?: boolean
  breadcrumb?: readonly string[]
}) {
  const query = useQuery(async () => {
    const doc = await repo.get(id)
    if (!doc) throw new Error("笔记不存在")
    return prepareDocument(doc, editing)
  }, [id, editing], prepared?.data.doc.id === id && prepared.editing === editing ? prepared : undefined)
  if (query.error)
    return (
      <div className="app-error">
        {query.error}
        <Action onClick={onBack}>返回</Action>
      </div>
    )
  if (!query.data) return <DelayedStatus key={`${id}-${editing}`} className="document-loading">正在读取笔记…</DelayedStatus>
  return (
    <LoadedRich
      key={`${id}-${editing}-${query.data.doc.revision}`}
      {...query.data}
      editing={editing}
      onBack={onBack}
      onEdit={onEdit}
      onMore={onMore}
      notify={notify}
      compact={compact}
      modal={modal}
      breadcrumb={breadcrumb}
    />
  )
}
function LoadedRich({
  doc,
  assets,
  editing,
  onBack,
  onEdit,
  onMore,
  notify,
  compact,
  modal,
  appearance,
  breadcrumb,
}: {
  appearance: { readerFont: string ; readerLine: string }
  doc: Document
  assets: Record<string, string>
  editing: boolean
  onBack(): void
  onEdit(): void
  onMore(anchor?: HTMLElement, document?: Document): void
  notify(message: string): void
  compact: boolean
  modal: boolean
  breadcrumb?: readonly string[]
}) {
  const fontSize =
      ({ small: 14, standard: 14, large: 19 } as Record<string, number>)[
        appearance.readerFont
      ] ?? 16,
    lineHeight =
      ({ compact: 1.6, comfortable: 24 / 14, loose: 2.4 } as Record<string, number>)[
        appearance.readerLine
      ] ?? 2
  const tab = useContext(DocumentTab)
  const page = useRef<HTMLElement>(null)
  const linkTarget = useRef(pendingAddress?.documentId === doc.id ? pendingAddress : undefined)
  const supported = useMemo(() => canEdit(doc.content), [doc.content])
  const initialContent = useMemo(() => supported
    ? withAssetUrls(doc.content.payload, assets)
    : "<p>此内容需要更新版本才能打开，原始内容已保留。</p>",
  [supported, doc.content.payload, assets])
  const kind = doc.presentation === "memo" ? "小记" : "笔记"
  const untitled = "无标题" + kind
  const useDefaultTitle = editing && supported && !compact && !doc.title.trim()
  const initiallyUntitled = useRef(!doc.title.trim() || doc.title.trim() === untitled)
  const [title, setTitle] = useState(
    useDefaultTitle ? untitled : doc.title,
  ),
    [status, setStatus] = useState<string>(saveMessages.saved),
    [link, setLink] = useState<string | null>(null),
    [table, setTable] = useState(false),
    [tagsOpen, setTagsOpen] = useState(false),
    [tags, setTags] = useState(doc.tags)
  const saveTone = status === saveMessages.saved ? "success" : status === saveMessages.failed ? "danger" : "warning"
  const saveStatus = useMemo(() => createSaveStatus(setStatus), [])
  useEffect(() => { saveStatus.activate(); return () => saveStatus.dispose() }, [saveStatus])
  const tagRef = useRef(doc.tags),
    tagsDirty = useRef(false)
  const allTags = useQuery(
    () => editing && supported ? repo.documentTags(doc.presentation) : Promise.resolve([]),
    [editing, supported, doc.presentation],
  )
  const current = useRef(doc),
    titleRef = useRef(title),
    titleInputRef = useRef<HTMLInputElement>(null),
    dirty = useRef(false),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    tail = useRef<Promise<unknown>>(Promise.resolve())
  titleRef.current = title
  const flushRef = useRef<() => Promise<void>>(async () => {})
  const preferences=useEditorPreferences(state=>state.value)
  const [countHost, setCountHost] = useState<Element | null>(null)
  useLayoutEffect(() => {
    if (editing && !compact) setCountHost(page.current?.closest(".library-workspace") ?? null)
  }, [editing, compact])
  const [wordCount, setWordCount] = useState<number | null>(null)
  const editor = useEditor(
    {
      extensions: doc.presentation === "memo" ? extensions.filter(extension=>extension.name!=="blockControls") : noteExtensions,
      enableInputRules: preferences.markdownShortcuts,
      content: initialContent,
      editable: editing && supported,
      editorProps: {
        handleScrollToSelection: handleToolbarScroll,
        attributes: state => ({
          "data-empty": String(state.doc.childCount===1 && state.doc.firstChild?.content.size===0),
          "data-placeholder": compact ? "此刻在想什么…" : "开始记录…",
          "aria-label": kind + "正文",
          spellcheck: String(useEditorPreferences.getState().value.spellcheck),
        }),
        handleClick: (_view, _pos, event) => {
          const a = (event.target as Element)?.closest("a[href]")
          // Bookmark NodeViews own their click and confirm before opening.
          if (a?.classList.contains("bookmark-link")) return false
          if (a && !editing) {
            const href = a.getAttribute("href") || ""
            if (/^(https?:\/\/|mailto:)/i.test(href))
              void openUrl(href).catch((e) => notify(String(e)))
            return true
          }
          return false
        },
        transformPastedHTML: (html) =>
          html
            .replace(/<(script|style|iframe|object)[\s\S]*?<\/\1>/gi, "")
            .replace(/\s+on\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
            .replace(/(?:javascript|file):/gi, "blocked:"),
      },
      onUpdate: ({ transaction }) => {
        if (!transaction.docChanged) return
        schedule()
      },
    },
    [doc.id, editing],
  )
  useEffect(() => {
    if (!editor || !editing || !preferences.showWordCount) return
    let pending: ReturnType<typeof setTimeout> | undefined
    const update = () => setWordCount(editorWordCount(editor.state.doc))
    const scheduleCount = () => {
      clearTimeout(pending)
      pending = setTimeout(update, 120)
    }
    update()
    editor.on("update", scheduleCount)
    return () => {
      editor.off("update", scheduleCount)
      clearTimeout(pending)
    }
  }, [editor, editing, preferences.showWordCount])
  useLayoutEffect(() => {
    if (!editor || compact || !page.current || breadcrumb === undefined) return
    const panel = editor.view.dom.parentElement?.querySelector<HTMLDetailsElement>(":scope > .yumo-knowledge")
    if (panel) return mountNoteOutline(page.current, panel)
  }, [editor, compact, breadcrumb !== undefined])
  useLayoutEffect(() => {
    if (!editor || !tab || compact) return
    const scroller = page.current?.closest<HTMLElement>(".library-document")
    if (!scroller) return
    const saved = tab.position
    // EditorContent is mounted before this layout effect. Restore before
    // the first paint so a returning tab cannot show the top for one frame.
    if (!linkTarget.current && saved?.documentId === doc.id && saved.editing === editing &&
        saved.revision === doc.revision && !editor.isDestroyed) {
      if (editing && saved.to < editor.state.doc.content.size)
        editor.commands.setTextSelection({ from: saved.from, to: saved.to })
      scroller.scrollTop = saved.scroll
    }
    return () => {
      if (editor.isDestroyed) return
      const { from, to } = editor.state.selection
      tab.remember({ documentId: doc.id, revision: current.current.revision, editing,
        scroll: scroller.scrollTop, from, to })
    }
  }, [editor, doc.id, editing, compact])
  const readerHeader = useRef<HTMLElement>(null)
  const readerTitle = useRef<HTMLHeadingElement>(null)
  const [showHeaderTitle, setShowHeaderTitle] = useState(false)
  useLayoutEffect(() => {
    const header = readerHeader.current
    const heading = readerTitle.current
    if (!header || !heading) return
    const scroller = header.closest(".library-document") ?? window
    // Compare the rendered edges after tab restoration, including wrapped titles.
    const update = () => {
      setShowHeaderTitle(heading.getBoundingClientRect().bottom <= header.getBoundingClientRect().bottom)
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(header)
    observer.observe(heading)
    scroller.addEventListener("scroll", update, { passive: true })
    return () => {
      observer.disconnect()
      scroller.removeEventListener("scroll", update)
    }
  }, [editor, editing, compact])
  useEffect(() => {
    if (!editor || !editing || !supported) return
    // Wait for EditorContent to attach; focus only when entering this editor,
    // never when the title changes or an autosave updates the status.
    const frame = requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      if (!compact && (initiallyUntitled.current || document.activeElement === titleInputRef.current)) {
        titleInputRef.current?.focus({ preventScroll: true })
        const input = titleInputRef.current
        if (input) input.setSelectionRange(input.value.length, input.value.length)
      } else {
        editor.view.focus()
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, editing, supported, compact])
  useEffect(() => {
    if (!editor) return;
    const cleanup = setKnowledgeContext(editor, { documentId: doc.id, version: editing ? 'draft' : 'published', open: openInternal,
      reference: async address => { const value = await repo.reference(address); if (value.node) value.node = withAssetUrls(value.node,await resolveAssets(value.node)); return value; }, backlinks: () => repo.backlinks(doc.id), copy: text => navigator.clipboard.writeText(text) });
    if (pendingAddress?.documentId === doc.id) {
      const address = pendingAddress; clearPendingAddress();
      requestAnimationFrame(() => { if (address.blockId && !jumpToBlock(editor, address.blockId)) notify('目标块不存在于当前版本中'); });
    }
    return cleanup;
  }, [editor, doc.id, editing]);
  useEffect(()=>{editor?.setOptions({enableInputRules:preferences.markdownShortcuts});editor?.view.dom.setAttribute("spellcheck",String(preferences.spellcheck))},[editor,preferences.markdownShortcuts,preferences.spellcheck])
  useEditorState({
    editor,
    selector: ({ editor }) =>
      editor
        ? {
            selection: editor.state.selection.from,
            revision: editor.state.doc.content.size,
            heading: editor.getAttributes("heading").level,
            alignment: alignments.map(([value]) => alignmentActive(editor, value)),
            active: Object.values(commands).map(name=>editor.isActive(name)),
            canUndo: editor.can().undo(), canRedo:editor.can().redo(),
          }
        : null,
  })
  function schedule(change: "content" | "tags" = "content") {
    if (!editing || !supported) return
    if (change === "content" || compact) dirty.current = true
    saveStatus.changed()
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      void flushRef.current().catch((e) => {
        saveStatus.failed()
        notify(String(e))
      })
    }, 650)
  }
  flushRef.current = async () => {
    clearTimeout(timer.current)
    if (!editor || (!dirty.current && !tagsDirty.current)) return void (await tail.current)
    const savingVersion = saveStatus.version()
    // Tags are document metadata. A tag-only edit must not create a body revision.
    const title = titleRef.current
    const payload = dirty.current ? editor.getJSON() as ContentNode : null
    dirty.current = false
    const job = tail.current
      .catch(() => {})
      .then(async () => {
        try {
          if (payload) current.current = await saveDraft(
            current.current,
            compact ? extractText(payload).slice(0, 80) : title,
            payload,
          )
          if (tagsDirty.current) {
            const saved = tagRef.current
            await repo.metadata(doc.id, { tags: saved })
            if (saved === tagRef.current) tagsDirty.current = false
          }
          saveStatus.saved(savingVersion)
        } catch (e) {
          if (payload) dirty.current = true
          saveStatus.failed()
          throw e
        }
      })
    tail.current = job
    await job
  }
  useEffect(() => {
    if (!editing) return
    const end = beginEditing(),
      unregister = registerFlush(() => flushRef.current())
    // Save the prefilled title through the same draft queue as user input.
    if (useDefaultTitle) schedule()
    return () => {
      clearTimeout(timer.current)
      unregister()
      end()
    }
  }, [editing, useDefaultTitle])
  useEffect(() => {
    if (!editor || editing || editor.isDestroyed) return
    // Library tabs own a nested scroll position. A delayed window restore
    // from a different reading context must not move the active page.
    const scroller = page.current?.closest<HTMLElement>(".library-document")
    if (scroller) return optimizeReaderText(editor.view.dom, fontSize, lineHeight, !!scroller.scrollTop)
    let cleanup = () => {}
    const hasBlockTarget = !!linkTarget.current?.blockId
    let active = true
    void repo.viewState(doc.id).then((state) => {
      if (!active || editor.isDestroyed) return
      cleanup = optimizeReaderText(
        editor.view.dom,
        fontSize,
        lineHeight,
        !!state.scrollTop,
      )
      if (!hasBlockTarget) window.scrollTo(0, state.scrollTop ?? 0)
    })
    let timer: ReturnType<typeof setTimeout>
    const save = () => {
      clearTimeout(timer)
      timer = setTimeout(
        () => void repo.saveViewState(doc.id, { scrollTop: window.scrollY }),
        200,
      )
    }
    window.addEventListener("scroll", save, { passive: true })
    return () => {
      active = false
      clearTimeout(timer)
      window.removeEventListener("scroll", save)
      cleanup()
    }
  }, [editor, editing])
  const apply = async (icon: string, execute = executeEditorCommand) => {
    if (!editor) return
    try {
      if (icon === "image") {
        const image = await importImage()
        if (image)
          editor
            .chain()
            .focus()
            .insertContent({
              type: "image",
              attrs: { assetId: image.id, src: image.src },
            })
            .run()
        return
      }
      if (icon === "link") {
        setLink(editor.getAttributes("link").href ?? "")
        return
      }
      if (icon === "table" && editor.isActive("table")) {
        setTable(true)
        return
      }
      execute(
        editor,
        {
          documentId: doc.id,
          sessionId: "desktop",
          revision: current.current.revision,
          action: commands[icon] as any,
          value: icon === "h1" ? "1" : icon === "h2" ? "2" : undefined,
        },
        new Map(Object.entries(assets)),
      )
    } catch (e) {
      notify(String(e))
    }
  }
  const publish = async () => {
    try {
      await flushRef.current()
      await repo.publish(doc.id, current.current.revision)
      changed()
      notify(compact ? "小记已保存" : "已发布")
      onBack()
    } catch (e) {
      notify(String(e))
    }
  }
  const back = async () => {
    try {
      await flushRef.current()
      changed()
      onBack()
    } catch (e) {
      notify(String(e))
    }
  }
  const history = (
    <div className="history-group">
      {(["undo", "redo"] as const).map((action) => (
        <Action
          key={action}
          className="history-button"
          label={action === "undo" ? "撤销" : "重做"}
          disabled={
            !editor ||
            !(action === "undo" ? editor.can().undo() : editor.can().redo())
          }
          onClick={() => editor?.chain().focus()[action]().run()}
        >
          <Icon name={action} size={17} />
        </Action>
      ))}
    </div>
  )
  const tagsView = (
    <MemoTagEditor
      allTags={allTags.data?.map((t) => t.tag) ?? []}
      open={tagsOpen}
      tags={tags}
      onChange={(value) => {
        setTags(value)
        tagRef.current = value
        tagsDirty.current = true
        schedule("tags")
      }}
    />
  )
  const renderTool = (tool: EditorTool) => (
    <TooltipProvider key={tool.icon} delayDuration={300}><Tooltip><TooltipTrigger asChild>
      <Action
        label={tool.label}
        className={`tool-button ${
          editor?.isActive(
            commands[tool.icon] ?? tool.icon,
            tool.icon === "h1"
              ? { level: 1 }
              : tool.icon === "h2"
                ? { level: 2 }
                : undefined,
          )
            ? "active"
            : ""
        }`}
        onClick={() => void apply(tool.icon, executeToolbarCommand)}
      >
        <Icon name={tool.icon} size={18} />
      </Action>
      </TooltipTrigger><TooltipContent side="bottom">
        {tool.label}
        {tool.keys && <kbd>{shortcutLabel(tool.keys)}</kbd>}
      </TooltipContent></Tooltip></TooltipProvider>
  )
  const tools = compact && (
    <div className="editor-toolbar" role="toolbar" aria-label="编辑工具" onMouseDownCapture={keepToolbarSelection}>
      {editor && <TextFormatTools editor={editor} defaultSize={fontSize} notify={notify} />}
      {editor && doc.presentation === "note" && <div className="tool-group" role="group" aria-label="段落对齐">
        {alignments.map(([value, label, icon]) => {
          const active = alignmentActive(editor, value)
          return <Action key={value} label={label} title={label} aria-pressed={active}
            className={`tool-button ${active ? "active" : ""}`}
            disabled={editor.isActive("codeBlock")}
            onClick={() => {
              try {
                applyTextFormat(editor, "textAlign", value)
              } catch (error) {
                notify(String(error))
              }
            }}>
            <Icon name={icon} size={18}/>
          </Action>
        })}
      </div>}
      {toolGroups.map((group) => (
        <div className="tool-group" key={group.name}>
          {group.tools.map(renderTool)}
        </div>
      ))}
    </div>
  )
  const countLabel = !compact && editing && preferences.showWordCount && wordCount !== null
    ? <div className="note-word-count">{wordCount.toLocaleString("zh-CN")} 字</div> : null
  const content = (
    <div className="production-editor" style={{ fontSize, lineHeight }}>
      <EditorContent editor={editor} />
      {editor && !editing && <RichBlockTools editing={false} editor={editor} notify={notify}/>}
    </div>
  )
  return (
    <main ref={page}
      className={
        compact
          ? `memo-rich-composer ${modal ? "memo-dialog-editor" : "memo-editor"}`
          : editing
            ? "page compose-page"
            : "page inner-page article-page note-reader"
      }
      onKeyDownCapture={(e) => {
        if (!editing || !supported) return
        const target = e.target as HTMLElement
        if (!e.currentTarget.contains(target) || !target.closest(".tiptap, .compose-title")) return
        editorShortcut(e.nativeEvent,
          () => void flushRef.current().then(() => notify("草稿已保存"), error => notify(String(error))),
          () => void publish())
      }}
      onKeyDown={(e) => {
        if (!editing || !supported || e.defaultPrevented || e.nativeEvent.isComposing || e.keyCode === 229 ||
            e.metaKey === e.ctrlKey || !e.currentTarget.contains(e.target as Node) ||
            !(e.target as HTMLElement).closest(".tiptap")) return
        const shortcut = toolGroups
          .flatMap((g) => g.tools)
          .find(
            (t) =>
              t.code === e.code &&
              (e.metaKey || e.ctrlKey) &&
              !!t.alt === e.altKey &&
              !!t.shift === e.shiftKey,
          )
        if (shortcut) {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) void apply(shortcut.icon)
        }
      }}
    >
      {editing && supported ? (
          <>
            {compact ? <div className="editor-chrome">
              <header className="editor-header">
                <div className="editor-header-side">
                  <div className="editor-header-title"><strong>小记</strong><small data-save-tone={saveTone}>{status}</small></div>
                </div>
                <div className="editor-header-side end">
                  <Action className="icon-button" label={kind + "操作"} onClick={event=>onMore(event.currentTarget, doc)}>
                    <Icon name="more" />
                  </Action>
                  <Action className="publish-button" onClick={() => void publish()}>保存</Action>
                </div>
              </header>
              {tools}
              {tagsView}
            </div> : <header className="editor-chrome note-edit-bar">
              {editor && <NoteToolbar editor={editor} defaultSize={fontSize} notify={notify}
                insert={icon => void apply(icon, executeToolbarCommand)} renderTool={renderTool}/>}
              <div className="note-editor-actions workspace-action-group" role="group" aria-label={kind + "编辑操作"}>
                <span className="note-save-status" role="status" aria-live="polite" title={status} data-save-tone={saveTone}>
                  {saveTone === "danger" ? <Action className="note-save-retry" label="保存失败，点击重试"
                    onClick={() => { saveStatus.changed(); void flushRef.current().catch(error => notify(String(error))) }}>
                    <span>保存失败<span className="note-save-label">，</span><span className="note-retry-label">重试</span></span>
                  </Action> : <><span className="note-save-label">{saveTone === "success" ? "已保存" : "保存中…"}</span>
                    <span className="note-save-compact" aria-label={status}>{saveTone === "success" ? <Icon name="check" size={16}/> : "…"}</span></>}
                </span>
                <HeroButton className="note-publish-button" variant="primary" size="sm" onPress={()=>void publish()}>发布</HeroButton>
                <HeroButton isIconOnly className="note-editor-more" variant="ghost" size="sm" aria-label={kind + "操作"} aria-haspopup="menu" onPress={event=>onMore(event.target as HTMLButtonElement, doc)}><Icon name="more" size={18}/></HeroButton>
              </div>
            </header>}
            <section className="compose-editor">
              {!compact && breadcrumb !== undefined && <div className="note-outline-slot" />}
              {!compact && (
                <Input
                  ref={titleInputRef}
                  autoFocus={initiallyUntitled.current}
                  onFocus={event => { if (initiallyUntitled.current) { event.currentTarget.setSelectionRange(event.currentTarget.value.length, event.currentTarget.value.length); initiallyUntitled.current = false } }}
                  className="compose-title"
                  aria-label={kind + "标题"}
                  value={title}
                  placeholder={untitled}
                  onChange={(e) => {
                    titleRef.current = e.target.value
                    setTitle(e.target.value)
                    tab?.rename(e.target.value)
                    schedule()
                  }}
                />
              )}
              {!compact && doc.presentation === "note" && tagsView}
              {compact && <div className="compose-meta"><span role="status" aria-live="polite" data-save-tone={saveTone}>{status}</span>{preferences.showWordCount && editor && wordCount !== null ? ` · ${wordCount} 字` : ""}</div>}
              {content}
            </section>
            {countLabel && (countHost ? createPortal(countLabel, countHost) : countLabel)}
          </>
      ) : (
        <>
          <header ref={readerHeader} className="library-reader-header">
            {breadcrumb === undefined && <Action className="icon-button" label="返回" onClick={onBack}><Icon name="back"/></Action>}
            <div className="reader-header-context">
              {!compact && (
                <span className="reader-header-title" aria-hidden={!showHeaderTitle} title={title || untitled}>{title || untitled}</span>
              )}
              <div className="reader-header-path" aria-hidden={showHeaderTitle}>
                {!!breadcrumb?.length && <Breadcrumbs separator={<span><Icon name="chevron" size={12}/></span>} className="library-breadcrumb" aria-label="笔记位置" isDisabled>
                  {breadcrumb.map((name,index)=><Breadcrumbs.Item key={`${index}-${name}`}>{name}</Breadcrumbs.Item>)}
                </Breadcrumbs>}
              </div>
            </div>
            {compact ? <>
              {supported && <Action className="library-edit" variant="default" onClick={onEdit}><Icon name="edit" size={16}/>编辑{kind}</Action>}
              <Action className="library-reader-more" label={kind + "操作"} onClick={event=>onMore(event.currentTarget, doc)}><Icon name="more" size={18}/></Action>
            </> : <div className="note-reader-actions workspace-action-group" role="group" aria-label={kind + "阅读操作"}>
              {supported && <HeroButton className="library-edit-button" variant="secondary" size="sm" onClick={onEdit}><Icon name="edit" size={16}/>编辑{kind}</HeroButton>}
              <HeroButton isIconOnly className="library-more-button" variant="ghost" size="sm" aria-label={kind + "操作"} aria-haspopup="menu" onPress={event=>onMore(event.target as HTMLButtonElement, doc)}><Icon name="more" size={18}/></HeroButton>
            </div>}
          </header>
          <article className="article reading-body">
            {!compact && breadcrumb !== undefined && <div className="note-outline-slot" />}
            {!compact && <h1 ref={readerTitle}>{title || untitled}</h1>}
            <div className="article-meta">
              {doc.presentation === "note" && <time>{documentDay(doc.createdAt)}创建</time>}
              <time>{documentDay(doc.updatedAt)}更新</time>
              {!compact && doc.presentation === "note" && doc.tags.length > 0 && (
                <MemoTags className="note-reader-tags" tags={doc.tags} />
              )}
            </div>
            {content}
          </article>

        </>
      )}
      <ModalPresence>{link !== null && (
        <Sheet title="链接"
          submit={
            <Action
              className="primary-wide"
              onClick={() => {
                if (!link) editor?.chain().focus().unsetLink().run()
                else if (/^(https?:\/\/|mailto:)/i.test(link))
                  editor
                    ?.chain()
                    .focus()
                    .extendMarkRange("link")
                    .setLink({ href: link })
                    .run()
                else {
                  notify("请输入 http、https 或 mailto 链接")
                  return
                }
                setLink(null)
              }}
            >
              应用
            </Action>
          } closing={false} onClose={() => setLink(null)}>
          <Input
            className="editor-link-input"
            aria-label="链接地址"
            value={link}
            onChange={(e) => setLink(e.target.value)}
          />

        </Sheet>
      )}</ModalPresence>
      <ModalPresence>{table && (
        <Sheet title="表格操作" closing={false} onClose={() => setTable(false)}>
          {editor && <div className="table-action-groups">
            {tableGroups.map(([group, items]) => (
              <section key={group} aria-label={group}>
                {items.map(([label, action, icon]) => (
                  <Action key={action} className="table-operation"
                    data-danger={action.startsWith("delete")}
                    disabled={action === "mergeCells" ? !editor.can().mergeCells()
                      : action === "splitCell" ? !editor.can().splitCell() : false}
                    onClick={() => {
                      try {
                        executeEditorCommand(editor, {
                          documentId: doc.id, sessionId: "desktop", revision: current.current.revision, action,
                        }, new Map(Object.entries(assets)))
                        setTable(false)
                      } catch (error) {
                        notify(String(error))
                      }
                    }}>
                    <Icon name={icon} size={18}/>{label}
                  </Action>
                ))}
              </section>
            ))}
          </div>}
        </Sheet>
      )}</ModalPresence>
    </main>
  )
}
