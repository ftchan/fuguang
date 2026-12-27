import { firstDirectoryNote } from "./services/firstDirectoryNote"
import { AccessGate } from "./components/AppAccess"
import { shortcutAction } from "./services/shortcuts"
import { waitForMigration } from "./services/storageMigration"
import { listenForMcp } from "./services/mcpListener"
import { DocumentTab, type DocumentPosition } from "./components/DocumentTab"
import { WorkspaceTabs } from "./components/WorkspaceTabs"
import { closeShortcutTarget, tabsToClose, type CloseScope, startWorkspace, workspaceReducer, type WorkspaceTab } from "./services/workspaceTabs"
import {LibraryDropdown,LibraryMenuIcon} from './components/LibraryDropdown'
import {LibraryChoices} from './components/LibraryChoices'
import {ModalPresence} from './components/ModalPresence'
import {showToast} from "./services/notifications"
import {AvatarColorPicker} from "./components/AvatarColorPicker"
import { avatarColorStyle } from "./services/avatar"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import { setPendingAddress } from './services/knowledge';
import type { InternalAddress } from '@yumo/core/domain/knowledge.ts';
import { dailyBackupIfEnabled, waitForLocalBackup } from "./services/backup"
import { Activity, useEffect, useEffectEvent, useLayoutEffect, useReducer, useRef, useState } from "react"
import { listen } from "@tauri-apps/api/event"
import { invoke } from "@tauri-apps/api/core"
import { getCurrentWindow } from "@tauri-apps/api/window"
import {
  SideNav, SettingsNav,
  Home,
  Profile,
  AllLibraries,
  LibraryComposer,
  Sheet,
  Action,
  Icon,
  TopBar,
  HomeMenu,
  ConfirmDialog,
  type Screen,
  type ThemeMode,
  type SettingId,
  type Account,
  type KnowledgeBase as ViewLibrary,
  type ConfirmRequest,
} from "./components/Design"
import { MemoPaper } from "./components/MemoPaper"
import { RichDocument, prepareDocument, type PreparedDocument } from "./components/RichDocument"
import { Catalog } from "./pages/Catalog"
import { Settings } from "./pages/Settings"
import { Memos } from "./pages/Memos"
import { Search } from "./pages/Search"
import { AiChat } from "./pages/AiChat"
import "./services/knowledgeApi"
import {
  repo,
  useDataVersion,
  initialize,
  changed,
  flushAll,
  documentDate,
} from "./services/data"
import { useQuery } from "./services/hooks"
import { useNoteActivity } from "./services/paging"
import type { NoteActivity } from "@yumo/core/storage/DocumentRepository.ts"
import { autoSync, useSync, stopSync } from "./services/sync"
import {
  exportDocument,
  printNote,
  clearPrintPreview,
} from "./services/transfer"
import { db, isTauri } from "./platform/native"
import type { Document, ContentEnvelope } from "@yumo/core/domain/document.ts"
import { parseLibraryCover } from "@yumo/core/domain/libraryCover.ts"
import { flushEditorPreferences, loadEditorPreferences, useEditorPreferences } from "./services/preferences"
import { installContentSelection } from './services/contentSelection'
import { useSidebar } from "./components/useSidebar"

let starting: Promise<void> | undefined
const defaultAvatarSwatch = "#525252"

export default function App() {
  useEffect(() => installContentSelection(document), [])
  if (!isTauri()) return <div className="app-error">请使用浮光笔记桌面应用打开。</div>
  return <AccessGate><Startup/></AccessGate>
}

function Startup() {
  const [ready, setReady] = useState(false),
    [error, setError] = useState("")
  useEffect(() => {
    document.body.classList.add("native")
    starting ??= initialize().then(loadEditorPreferences)
    starting.then(
      () => setReady(true),
      (e) => setError(String(e)),
    )
  }, [])
  if (error)
    return (
      <div className="app-error">
        <h1>浮光笔记</h1>
        <p>{error}</p>
      </div>
    )
  if (!ready) return <div className="app-error">正在打开本地资料…</div>
  return <Workspace />
}
function Workspace() {

  const [workspace, dispatch] = useReducer(workspaceReducer, undefined, () => {
    const start = useEditorPreferences.getState().value.startPage
    const last = localStorage.getItem("shiye-last-page")
    return startWorkspace(start === "memos" ? "memos" :
      start === "last" && (last === "memos" || last === "libraries") ? last : "home")
  })
  const current = workspace.tabs.find(t => t.id === workspace.active)!
  const { screen, libraryId, documentId = null, editing = false, setting = "appearance" } = current
  const [documentOpenRequest, setDocumentOpenRequest] = useState(0)
  const [manageLibrary, setManageLibrary] = useState(false)
  const [newMemoOpen, setNewMemoOpen] = useState(false),
    [memoComposeRequest, setMemoComposeRequest] = useState(0),
    [createLibrary, setCreateLibrary] = useState(false),
    [libraryMenu, setLibraryMenu] = useState(false),

    [librarySort, setLibrarySort] = useState(
      () => localStorage.getItem("shiye-library-sort") || "最近更新",
    ),
    [layout, setLayout] = useState<"list" | "grid">("list"),
    [theme, setTheme] = useState<ThemeMode>(
      () => localStorage.getItem("shiye-theme") as ThemeMode || "system",
    ),
    [notice, setNotice] = useState<{
      text: string
      undo?: () => Promise<void>
    } | null>(null),
    [confirm, setConfirm] = useState<ConfirmRequest | null>(null),
    [actionDoc, setActionDoc] = useState<string | null>(null),
    [actionAnchor,setActionAnchor] = useState<HTMLElement|null>(null),
    [actionInitialDoc, setActionInitialDoc] = useState<Document | null>(null),
    [removedMemo, setRemovedMemo] = useState<{ id: string } | null>(null),
    [profile, setProfile] = useState<Account>({
      name: "本地用户",
      email: "",
      phone: "",
      tone: "graphite",
    }),
    [tab, setTab] = useState<NoteActivity>("edited"),
    [homeLibrary, setHomeLibrary] = useState<string>()
  const { collapsed, toggle, divider } = useSidebar()
  useEffect(() => { if (["home","memos","libraries"].includes(screen)) localStorage.setItem("shiye-last-page",screen) }, [screen])
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
      undefined,
    ),
    navigating = useRef(false)
  const libraries = useQuery(() => repo.libraries()),
    stats = useQuery(async () => {
      if (screen !== "profile") return null
      const [words, memos, activity, s3, webdav] = await Promise.all([
        repo.wordCount(),
        repo.count({ presentation: "memo" }),
        repo.activity(),
        repo.preference("syncConfiguration:s3", null),
        repo.preference("syncConfiguration:webdav", null),
      ])
      const dates = new Set(
        activity.map((a) => new Date(a.created_at).toDateString()),
      )
      const heat = Array.from({ length: 28 }, (_, i) => {
        const date = new Date()
        date.setDate(date.getDate() - 27 + i)
        return Math.min(
          3,
          activity.filter(
            (a) =>
              new Date(a.created_at).toDateString() === date.toDateString(),
          ).length,
        )
      })
      return {
        words,
        memos,
        days: dates.size,
        heat,
        syncLabels: {
          s3: s3 ? "已配置" : "未配置",
          webdav: webdav ? "已配置" : "未配置",
        },
      }
    }, [screen])
  const [viewsRevision, refreshViews] = useReducer(value => value + 1, 0)
  useEffect(() => {
    if (homeLibrary && libraries.data && !libraries.data.some(l => l.id === homeLibrary)) setHomeLibrary(undefined)
  }, [libraries.data, homeLibrary])
  const docs = useNoteActivity(tab, homeLibrary, viewsRevision, workspace.tabs.some(t => t.screen === "home"))
  const memoTags = useQuery(() => repo.memoTags())
  const notify = (text: string, undo?: () => Promise<void>) => {
    showToast(text,undo?async()=>{await undo();changed()}:undefined)
  }

  const run = async (fn: () => Promise<unknown>) => {
    try {
      return await fn()
    } catch (e) {
      notify(String(e))
    }
  }
  // Refresh metadata in one query when sync, move, rename or trash changes the repository.
  // Never replace the current draft title with an older database snapshot.
  const openIds = workspace.tabs.flatMap(t => t.documentId ? [t.documentId] : [])
  const metadata = useQuery(async () => {
    if (!openIds.length) return null
    const rows = await db.getAllAsync<{ id: string; title: string; libraryId: string | null }>(
      "SELECT id, title, knowledge_base_id AS libraryId FROM documents WHERE deleted_at IS NULL AND id IN (SELECT value FROM json_each(?))",
      JSON.stringify(openIds),
    )
    return { ids: openIds, rows }
  }, [openIds])
  useEffect(() => {
    if (metadata.data) dispatch({ type: "reconcile", ...metadata.data })
  }, [metadata.data])
  const directoryState = useRef(new Map<string, Record<string, boolean>>())
  const positions = useRef(new Map<string, DocumentPosition>())
  const scrollPanel = useRef<HTMLDivElement>(null)
  const offsets = useRef(new Map<string, number>())
  const openSequence = useRef(0)
  const [prepared, setPrepared] = useState<PreparedDocument>()
  const transition = async (apply: () => void) => {
    if (navigating.current) return
    navigating.current = true
    openSequence.current++
    try {
      await flushAll()
      clearPrintPreview()
      offsets.current.set(current.id, scrollPanel.current?.scrollTop ?? window.scrollY)
      setManageLibrary(false)
      setPrepared(undefined)
      apply()
    } catch (e) {
      notify(String(e))
    } finally {
      navigating.current = false
    }
  }
  useLayoutEffect(() => {
    const offset = offsets.current.get(current.id) ?? 0
    window.scrollTo(0, scrollPanel.current ? 0 : offset)
    if (scrollPanel.current) scrollPanel.current.scrollTop = offset
  }, [current.id])
  useLayoutEffect(() => {
    for (const key of offsets.current.keys()) {
      if (!workspace.tabs.some(t => t.id === key)) {
        offsets.current.delete(key)
        positions.current.delete(key)
      }
    }
  }, [current.id, workspace.tabs.length])
  const navigate = (next: Screen) => transition(() =>
    dispatch({ type: "open", tab: { id: next, screen: next } }))
  const selectTab = (id: string) => {
    if (current.id !== id) void transition(() => dispatch({ type: "select", id }))
  }
  const closeTab = (id: string, scope?: CloseScope) => {
    const ids = tabsToClose(workspace, id, scope)
    if (!ids.length) return
    const close = () => dispatch({ type: "close", id, scope })
    if (ids.includes(current.id)) void transition(close)
    else close()
  }
  useEffect(() => {
    void repo
      .preference<Account>("desktopProfile", {
        name: "本地用户",
        email: "",
        phone: "",
        tone: "graphite",
      })
      .then(setProfile)
  }, [])
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)")
    const apply = () => {
      document.documentElement.dataset.palette = "yuque"
      document.documentElement.dataset.theme =
        theme === "dark" || (theme === "system" && media.matches)
          ? "dark"
          : "light"
    }
    apply()
    localStorage.setItem("shiye-theme", theme)
    localStorage.setItem("shiye-palette", "yuque")
    media.addEventListener("change", apply)
    return () => media.removeEventListener("change", apply)
  }, [theme])
  useEffect(() => {
    let disposed = false,
      closing = false
    const unlisteners: Array<() => void> = []
    const close = async () => {
      if (closing) return
      closing = true
      try {
        await waitForMigration()
        await waitForLocalBackup()
        await stopSync()
        await flushAll()
        await flushEditorPreferences()
        await invoke("finish_exit")
      } catch (error) {
        closing = false
        notify(`保存失败，未退出应用：${error}`)
      }
    }
    for (const pending of [
      getCurrentWindow().onCloseRequested((e) => {
        e.preventDefault()
        void close()
      }),
      listen("yumo-exit-requested", () => void close()),
      listenForMcp(),
    ])
      void pending.then((off) => {
        if (disposed) off()
        else unlisteners.push(off)
      })
    const focus = () => {
      void dailyBackupIfEnabled().catch((e)=>notify(`自动备份失败：${e}`)).then(()=>autoSync()).catch((e) => notify(String(e)))
    }
    focus()
    const backupTimer=window.setInterval(()=>{if(document.visibilityState==="visible")void dailyBackupIfEnabled().catch(e=>notify(`自动备份失败：${e}`))},60*60*1000)
    window.addEventListener("focus", focus)
    return () => {
      disposed = true
      unlisteners.forEach((off) => off())
      clearInterval(backupTimer)
      window.removeEventListener("focus", focus)
      clearTimeout(noticeTimer.current)
    }
  }, [])
  const [directoryReveal, setDirectoryReveal] = useState(0)
  const revealSidebarNote = (id: string) => {
    setDirectoryReveal(value => value + 1)
    void repo.recordLibraryView(id).catch(error => notify(String(error)))
  }
  const openDocument = (id: string, address?: InternalAddress, directory?: { libraryId: string; editNew?: boolean; reveal?: boolean }) =>
    void run(async () => {
      const editNew = directory?.editNew ?? false
      const sequence = ++openSequence.current
      if (id === documentId && !address && !editNew) {
        if (directory?.reveal) revealSidebarNote(directory.libraryId)
        return
      }
      const version = useDataVersion.getState().version
      const target = await repo.get(id)
      if (sequence !== openSequence.current) return
      if (!target || target.deletedAt !== null) throw new Error("目标文档未同步或已删除")
      // A sync may have changed a visible directory entry since it was listed.
      if (directory && (target.presentation !== "note" || target.knowledgeBaseId !== directory.libraryId)) {
        changed()
        return
      }
      const existing = workspace.tabs.find(t => t.documentId === id)
      const openInEditor = editNew || address?.version === "draft"
      const next: WorkspaceTab = {
        id: existing?.id ?? (editNew && !documentId && screen === "library" ? current.id : "doc-" + id),
        documentId: id, title: target.title, libraryId: target.knowledgeBaseId,
        screen: target.presentation === "note" ? "library" : openInEditor ? "compose" : "article",
        editing: openInEditor, origin: current.id,
      }
      // Keep the current view intact until the destination can render. Prepare
      // data only, never mount two editors or expose a draft in a reading tab.
      const refresh = !!address || editNew
      const edit = !!(existing && !refresh ? existing.editing : next.editing)
      const data = screen === "library" && target.knowledgeBaseId === libraryId &&
        next.screen === "library" && id !== documentId
        ? await prepareDocument(target, edit) : undefined
      if (sequence !== openSequence.current) return
      await transition(() => {
        if (directory?.reveal) revealSidebarNote(directory.libraryId)
        if (data) setPrepared({ data, editing: edit, version })
        if (address) setPendingAddress(address)
        if (refresh) setDocumentOpenRequest(value => value + 1)
        else void repo.recordView(id).then(() => refreshViews()).catch(error => notify(String(error)))
        dispatch({ type: "open", tab: next, refresh })
      })
    })
  const openRef = useRef(openDocument)
  openRef.current = openDocument
  useEffect(() => {
    const listener = (event: Event) => {
      const address = (event as CustomEvent<InternalAddress>).detail
      openRef.current(address.documentId, address)
    }
    window.addEventListener("yumo-open-document", listener)
    return () => window.removeEventListener("yumo-open-document", listener)
  }, [])
  const openLibrary = (id: string, manage = false) =>
    void transition(() => {
      setManageLibrary(manage)
      const existing = current.libraryId === id && screen === "library" ? current : workspace.tabs.find(t => t.libraryId === id && t.screen === "library")
      if (existing) dispatch({ type: "open", tab: existing })
      else dispatch({ type: "open", tab: { id: "lib-" + crypto.randomUUID(), screen: "library", libraryId: id } })
      void repo.recordLibraryView(id)
    })
  const openSidebarLibrary = (id: string) => void run(async () => {
    const sequence = ++openSequence.current
    const entries = await repo.directory(id)
    if (sequence !== openSequence.current) return
    const first = firstDirectoryNote(entries)
    if (!first) return openLibrary(id)
    openDocument(first, undefined, { libraryId: id, reveal: true })
  })
  const [choosingLibrary,setChoosingLibrary]=useState(false)
  const [libraryChoiceClosing,setLibraryChoiceClosing]=useState(false)
  const pendingNoteParent=useRef<string | undefined>(undefined)
  const pendingNoteLibrary=useRef<string | undefined>(undefined)
  const create = async (kind: "note" | "memo", parent?: string, destination?:string) => {
    await run(async () => {
      await flushAll()
      if (kind === "memo") {
        dispatch({ type: "open", tab: { id: "memos", screen: "memos" } })
        setMemoComposeRequest(value => value + 1)
        return
      }
      if(!destination){pendingNoteParent.current=parent;pendingNoteLibrary.current=undefined;setLibraryChoiceClosing(false);setChoosingLibrary(true);return}
      const requested=destination
      const target=(await repo.libraries()).some(lib=>lib.id===requested)?requested:"inbox"
      const id = await repo.create(kind, target)
      if (parent && target === libraryId) await repo.moveDocument(id, target, parent)
      setManageLibrary(false)
      dispatch({ type: "open", tab: { id: "doc-" + id, screen: "library", libraryId: target, documentId: id, editing: true } })
      changed()
    })
  }
  const openSetting = (id: SettingId) => void transition(() =>
    dispatch({ type: "open", tab: { id: "setting-"+id, screen: "setting", setting: id } }))
  const handleShortcut = useEffectEvent((e: KeyboardEvent) => {
    const action = shortcutAction(e)
    if (!action || action === "save" || action === "publish") return
    // Editors retain hidden menus and non-modal toasts use role="alertdialog".
    const overlays = document.querySelectorAll('[aria-modal="true"],[role="dialog"],[role="alertdialog"]:not([aria-modal="false"]),[role="menu"],[role="listbox"]')
    if (Array.from(overlays).some(element => element.getClientRects().length)) return
    e.preventDefault()
    if (navigating.current || (e.repeat && action !== "next" && action !== "previous")) return
    switch (action) {
      case "note": case "memo": void create(action); break
      case "preferences": case "help": openSetting(action); break
      case "sidebar": toggle(); break
      case "search":
        if (screen === "search") document.querySelector<HTMLInputElement>(".search-header input")?.select()
        else void navigate("search")
        break
      case "close": {
        const target = closeShortcutTarget(workspace, /Mac/.test(navigator.platform))
        if (target === "hide") {
          void run(async () => {
            await flushAll()
            await flushEditorPreferences()
            await getCurrentWindow().hide()
          })
        } else if (target === "window") {
          void getCurrentWindow().close().catch(error => notify(`关闭窗口失败：${error}`))
        } else if (target === "tab") closeTab(current.id)
        break
      }
      case "next": case "previous": {
        const { tabs } = workspace
        selectTab(tabs[(tabs.indexOf(current) + (action === "next" ? 1 : -1) + tabs.length) % tabs.length].id)
      }
    }
  })
  useEffect(() => {
    const key = (e: KeyboardEvent) => handleShortcut(e)
    window.addEventListener("keydown", key)
    return () => window.removeEventListener("keydown", key)
  }, [])
  const lib = libraries.data?.find((l) => l.id === libraryId)
  const viewLibraries: ViewLibrary[] = [...(libraries.data ?? [])]
    .sort((a, b) =>
      librarySort === "名称"
        ? a.name.localeCompare(b.name, "zh-CN")
        : librarySort === "笔记数量"
          ? b.count - a.count
          : b.updatedAt - a.updatedAt,
    )
    .map((l) => {
      const cover = parseLibraryCover(l.cover)
      return {
        id: l.id,
        title: l.name,
        desc: l.description,
        count: l.count,
        updatedAt: l.updatedAt,
        symbol: cover.emoji
          ? String.fromCodePoint(parseInt(cover.emoji, 16))
          : l.name.slice(0, 1),
        cover: l.cover,
      }
    })
  const body = () => {
    switch (screen) {
      case "home":
        return (
          <Home onSearch={() => void navigate("search")} activeTab={tab} onTab={setTab} libraries={viewLibraries}
            libraryId={homeLibrary} onLibrary={setHomeLibrary} documents={docs}
            onArticle={openDocument} onCreate={() => setCreateLibrary(true)}
            onCompose={() => void create("note")} onMemo={() => void create("memo")}/>
        )
      case "libraries":
        return (
          <AllLibraries
            libraries={viewLibraries}
            layout={layout}
            onOpen={(l) => openLibrary(String(l.id))}
            sort={librarySort}
            onLayout={setLayout}
            onSort={(value) => {
              setLibrarySort(value)
              localStorage.setItem("shiye-library-sort", value)
            }}
            onCreate={() => setCreateLibrary(true)}
          />
        )
      case "library":
        return lib ? (
          <Catalog
            key={lib.id}
            directoryState={directoryState.current}
            revealRequest={directoryReveal}
            onOpenNote={(id, editNew) => openDocument(id, undefined, { libraryId: lib.id, editNew })}
            onSession={(id, editing, title) => {
              if (current.documentId !== id || current.editing !== editing || (!editing && current.title !== title))
                dispatch({ type: "update", id: current.id, patch: { documentId: id, editing, title: editing ? current.title || title : title } })
            }}
            documentId={documentId}
            editing={editing}
            request={documentOpenRequest}
            prepared={prepared}
            initialManage={manageLibrary}
            library={lib}
            onBack={() => void navigate("libraries")}
            onMore={(id,anchor,document)=>{setActionAnchor(anchor??null);setActionInitialDoc(document??null);setActionDoc(id)}}
            notify={notify}
            onDeleted={() => {
              dispatch({ type: "remove", ids: workspace.tabs.filter(t => t.libraryId === lib.id).map(t => t.id) })
              void navigate("libraries")
            }}
          />
        ) : (
          <div className="app-error">
            知识库不存在
            <Action onClick={() => void navigate("libraries")}>
              返回知识库
            </Action>
          </div>
        )
      case "search":
      case "memos":
      case "ai":
        return null
      case "article":
      case "compose":
        return documentId ? (
          <RichDocument
            id={documentId}
            editing={editing}
            onBack={() => {
              dispatch({ type: "update", id: current.id, patch: { editing: false, screen: "article" } })
              if (current.origin && workspace.tabs.some(t => t.id === current.origin)) selectTab(current.origin)
              else void navigate("home")
            }}
            onEdit={() => dispatch({ type: "update", id: current.id, patch: { editing: true, screen: "compose" } })}
            onMore={(_anchor, document) => {setActionAnchor(null);setActionInitialDoc(document??null);setActionDoc(documentId)}}
            notify={notify}
          />
        ) : null
      case "profile":
        return (
          <Profile
            syncLabels={stats.data?.syncLabels ?? {}}
            account={profile}
            themeLabel={
              { light: "浅色", dark: "深色", system: "跟随系统" }[theme]
            }
            libraryCount={viewLibraries.length}
            memoCount={stats.data?.memos ?? 0}
            words={stats.data?.words ?? 0}
            days={stats.data?.days ?? 0}
            activity={stats.data?.heat ?? Array(28).fill(0)}
            onOpenSetting={openSetting}
            onOpenAccount={() => void navigate("account")}
          />
        )
      case "setting":
        if (setting === "s3" || setting === "webdav") return null
        return (
          <Settings
            key={setting}
            id={setting}
            onBack={() => void navigate("profile")}
            theme={theme}
            onTheme={setTheme}
            notify={notify}
          />
        )
      case "account":
        return (
          <main className="page inner-page account-page">
            <TopBar title="个人信息" onBack={() => void navigate("profile")} />
            <section className="account-identity">
            <div className={`profile-avatar avatar-${profile.tone}`} style={avatarColorStyle(profile)}>
              {profile.name.slice(0, 1)}
            </div>
              <div className="account-avatar-options"><strong>头像颜色</strong>
            <div className="avatar-tones">
              {(["graphite", "clay", "sage", "slate", "sand"] as const).map(
                (tone) => (
                  <Action
                    key={tone}
                    label={({graphite:"石墨",clay:"陶土",sage:"鼠尾草",slate:"岩灰",sand:"沙色"})[tone]}
                    aria-pressed={tone === profile.tone}
                    className={`tone-swatch avatar-${tone} ${
                      tone === profile.tone ? "on" : ""
                    }`}
                    onClick={() => setProfile({ ...profile, tone })}
                  >
                    <span />
                  </Action>
                ),
              )}
              <AvatarColorPicker
                value={profile.customColor || defaultAvatarSwatch}
                onChange={color => setProfile(current => ({...current, tone: "custom", customColor: color}))}
              >
                <Action className={`avatar-custom-trigger ${profile.tone === "custom" ? "on" : ""}`} label="自定义头像颜色" aria-pressed={profile.tone === "custom"}>
                  <span className="avatar-custom-swatch" style={avatarColorStyle({tone: "custom", customColor: profile.customColor || defaultAvatarSwatch})}><Icon name="plus" size={14}/></span>
                  <span>自定义</span>
                </Action>
              </AvatarColorPicker>
            </div>
              </div>
            </section>
            <section className="account-fields">
              <Label className="setting-field">
                昵称
                <Input
                  className="field-input"
                  value={profile.name}
                  onChange={(e) =>
                    setProfile({ ...profile, name: e.target.value })
                  }
                />
              </Label>
            </section>
            <Action
              className="primary-wide"
              disabled={!profile.name.trim()}
              onClick={() =>
                void run(async () => {
                  await repo.setPreference("desktopProfile", profile)
                  await repo.setPreference("name", profile.name)
                  notify("个人信息已保存")
                })
              }
            >
              保存
            </Action>
          </main>
        )
    }
  }
  return (
    <>
      <ModalPresence>{choosingLibrary&&<Sheet title="选择知识库" closing={libraryChoiceClosing} onClose={()=>{pendingNoteLibrary.current=undefined;setLibraryChoiceClosing(true)}} afterClose={()=>{const target=pendingNoteLibrary.current;pendingNoteLibrary.current=undefined;setChoosingLibrary(false);if(target)void create("note",pendingNoteParent.current,target)}}><LibraryChoices libraries={libraries.data??[]} onChoose={id=>{if(libraryChoiceClosing)return;pendingNoteLibrary.current=id;setLibraryChoiceClosing(true)}}/></Sheet>}</ModalPresence>
      <div
        className={`native-titlebar ${collapsed ? "rail-collapsed" : ""}`}
        data-tauri-drag-region
        onMouseDown={(e) => {
          if (e.buttons === 1 && e.target === e.currentTarget)
            void getCurrentWindow().startDragging()
        }}
      >
        <WorkspaceTabs collapsed={collapsed} toggleSidebar={toggle} state={workspace} libraries={viewLibraries} select={selectTab} close={closeTab}
          togglePin={id => dispatch({ type: "togglePin", id })}
          move={(id, target) => dispatch({ type: "move", id, target })}/>
      </div>
      <div
        className={`app-shell nav-classic ${collapsed ? "rail-collapsed" : ""}`}
      >
        <SideNav
          current={screen}
          activeLibraryId={libraryId ?? undefined}
          libraries={viewLibraries}
          collapsed={collapsed}
          onChange={(s) => void navigate(s)}
          onCompose={() => void create("note")}
          onMemo={() => void create("memo")}
          onLibrary={() => setCreateLibrary(true)}
          onOpenLibrary={(l) => openSidebarLibrary(String(l.id))}
        />
        <div {...divider} />
        <div className="app-content">
          <div className="stage">
            {(screen === "setting" || screen === "account") && (
              <SettingsNav current={screen === "account" ? "account" : setting}
                back={() => void navigate("profile")} account={() => void navigate("account")} open={openSetting}/>
            )}
            <div ref={screen === "article" || screen === "compose" ? undefined : scrollPanel} className="stage-page" data-screen={screen} role="tabpanel"
              id="workspace-panel" aria-labelledby={"workspace-tab-"+current.id}>
              <DocumentTab.Provider value={{
                position: positions.current.get(current.id),
                remember: position => positions.current.set(current.id, position),
                rename: title => dispatch({ type: "update", id: current.id, patch: { title } }),
              }}>
                {body()}
              </DocumentTab.Provider>
              {workspace.tabs.map(t => t.setting && (t.setting === "s3" || t.setting === "webdav") ?
                <div key={t.id} hidden={current.id !== t.id}>
                  <Settings id={t.setting} onBack={() => void navigate("profile")} theme={theme} onTheme={setTheme} notify={notify}/>
                </div> : null)}
              {workspace.tabs.some(t => t.screen === "search") &&
                <Activity mode={screen === "search" ? "visible" : "hidden"}>
                  <Search onDocument={openDocument} onLibrary={openLibrary} notify={notify}/>
                </Activity>}
              {workspace.tabs.some(t => t.screen === "memos") &&
                <Memos visible={screen === "memos"} removedMemo={removedMemo} composeRequest={memoComposeRequest}
                    onComposeHandled={() => setMemoComposeRequest(0)} onMore={id => {setActionAnchor(null);setActionInitialDoc(null);setActionDoc(id)}} notify={notify}/>} 
              {workspace.tabs.some(t => t.screen === "ai") &&
                <div className="ai-tab-panel" hidden={screen !== "ai"}><AiChat notify={notify}/></div>}
            </div>
          </div>
        </div>
      </div>
      <ModalPresence>{newMemoOpen && (
        <Sheet title="写小记" closing={false} onClose={() => void run(async () => {
          await flushAll()
          setNewMemoOpen(false)
        })}>
          <MemoPaper allTags={memoTags.data?.map(tag => tag.tag) ?? []} notify={notify}
            draftKey="yumo-memo-dialog-draft-v1" onPublished={() => setNewMemoOpen(false)} />
        </Sheet>
      )}</ModalPresence>
      <ModalPresence>{createLibrary && (
        <LibraryComposer
          onClose={() => setCreateLibrary(false)}
          onSave={(title, desc, cover) =>
            void run(async () => {
              const id = await repo.putLibrary(title, desc, cover)
              notify("知识库创建成功")
              changed()
              setCreateLibrary(false)
              openLibrary(id)
            })
          }
        />
      )}</ModalPresence>
      <ModalPresence>{libraryMenu && (
        <HomeMenu
          libraries={viewLibraries}
          sort={librarySort}
          onSort={(value) => {
            setLibrarySort(value)
            localStorage.setItem("shiye-library-sort", value)
          }}
          onManage={(id) => openLibrary(id, true)}
          layout={layout}
          onLayout={setLayout}
          onClose={() => setLibraryMenu(false)}
        />
      )}</ModalPresence>
      <ModalPresence>{actionDoc && (
        <DocumentActions
          id={actionDoc}
          anchor={actionAnchor}
          initialDoc={actionInitialDoc}
          notify={notify}
          onClose={() => {setActionDoc(null);setActionAnchor(null);setActionInitialDoc(null)}}
          onDeleted={(doc) => {
            setActionDoc(null)
            setActionAnchor(null)
            setActionInitialDoc(null)
            dispatch({ type: "remove", ids: workspace.tabs.filter(t => t.documentId === doc.id).map(t => t.id) })
            if (doc.presentation === "memo") {
              setRemovedMemo({ id: doc.id })
              if (screen !== "memos") void navigate("memos")
            } else {
              void navigate("home")
            }
          }}
        />
      )}</ModalPresence>
      <ModalPresence>{confirm && (
        <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />
      )}</ModalPresence>

    </>
  )
}
function DocumentActions({
  id,
  anchor,
  initialDoc,
  notify,
  onClose,
  onDeleted,
}: {
  id: string
  anchor?: HTMLElement|null
  initialDoc?: Document|null
  notify(s: string, undo?: () => Promise<void>): void
  onClose(): void
  onDeleted(doc: Document): void
}) {
  const [panel, setPanel] =
      useState<"main" | "delete" | "move" | "tags" | "history" | "restore">("main"),
    [tags, setTags] = useState(""),
    [restoreRevision,setRestoreRevision]=useState<number|null>(null),
    [busy, setBusy] = useState(false)
  const q = useQuery(async () => {
    await flushAll()
    const doc = await repo.get(id)
    if (!doc) throw new Error("文档不存在")
    return doc
  }, [id])
  const needsDetails = panel === "move" || panel === "history" || panel === "restore"
  const details = useQuery(async () => {
    if (!needsDetails) return { libraries: [], history: [] as {
      revision: number
      title: string
      envelope: string
      created_at: number
    }[] }
    const [libraries, history] = await Promise.all([
      repo.libraries(),
      db.getAllAsync<{
        revision: number
        title: string
        envelope: string
        created_at: number
      }>(
        "SELECT * FROM revisions WHERE document_id=? ORDER BY revision DESC LIMIT 100",
        id,
      ),
    ])
    return { libraries, history }
  }, [id, needsDetails])
  const visibleDoc = q.data ?? initialDoc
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
  return (
    <DocumentActionSurface anchor={anchor}
      busy={busy}
      submit={
        !visibleDoc || (q.error && !initialDoc) ? null : panel === "delete" ? (
          <Action
            className="primary-wide"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await flushAll()
                await repo.trashDocument(id)
                onDeleted(visibleDoc)
                notify(visibleDoc.presentation === "memo" ? "已删除小记" : "已删除笔记", () => repo.restoreDocument(id))
              })
            }
          >
            删除
          </Action>
        ) : panel === "tags" ? (
          <Action
            className="primary-wide"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                await repo.metadata(id, {
                  tags: tags
                    .split(/[,，]/)
                    .map((t) => t.trim())
                    .filter(Boolean),
                })
                onClose()
              })
            }
          >
            保存
          </Action>
        ) : panel === "restore" ? (
          <Action className="primary-wide" disabled={busy} onClick={()=>void run(async()=>{await flushAll();const doc=await repo.get(id),saved=details.data?.history.find(h=>h.revision===restoreRevision);if(!doc||!saved)throw new Error('历史版本不存在');await repo.save(id,doc.revision,saved.title,JSON.parse(saved.envelope)as ContentEnvelope);onClose();notify('历史版本已恢复');})}>恢复</Action>
        ) : null
      }
      dropdown={panel === "main"} kind={panel === "delete" ? "danger" : panel === "restore" ? "confirm" : "default"}
      title={
        {
          main: visibleDoc?.presentation === "memo" ? "小记操作" : "笔记操作",
          delete: visibleDoc?.presentation === "memo" ? "删除小记？" : "删除笔记？",
          move: "移动到知识库",
          tags: "标签",
          history: "历史版本",
          restore:"恢复历史版本",
        }[panel]
      }
      closing={false}
      onClose={onClose}
      className={panel === "delete" ? "document-delete-confirm" : undefined}
      onBack={panel !== "main" && panel !== "delete" ? () => setPanel("main") : undefined}
    >
      {q.error && !visibleDoc ? (
        <p className="inline-error">{q.error}</p>
      ) : !visibleDoc ? (
        <p>正在读取…</p>
      ) : (
        <>
          <div className="sheet-actions">
            {panel === "main" && (
              <>
                <Action role="menuitem" tabIndex={anchor ? -1 : undefined}
                  className={anchor ? "library-menu-action" : "sheet-action plain"}
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      const nextPinned = !visibleDoc.pinned
                      await repo.metadata(id, { pinned: nextPinned })
                      notify(nextPinned ? "已置顶" : "已取消置顶")
                      onClose()
                    })
                  }
                >
                  {anchor ? <LibraryMenuIcon name="pin"/> : <Icon name="pin" size={18}/>}{visibleDoc.pinned ? "取消置顶" : "置顶"}
                </Action>
                <Action role="menuitem" tabIndex={anchor ? -1 : undefined}
                  className={anchor ? "library-menu-action" : "sheet-action plain"}
                  onClick={() => {
                    setTags(visibleDoc.tags.join("，"))
                    setPanel("tags")
                  }}
                >
                  <Icon name="tag" size={18}/>标签
                </Action>
                {visibleDoc.presentation === "note" && <Action role="menuitem" tabIndex={anchor ? -1 : undefined}
                  className={anchor ? "library-menu-action" : "sheet-action plain"}
                  onClick={() => setPanel("move")}
                >
                  <Icon name="folder" size={18}/>移动到知识库
                </Action>}
                <Action role="menuitem" tabIndex={anchor ? -1 : undefined}
                  className={anchor ? "library-menu-action" : "sheet-action plain"}
                  onClick={() => setPanel("history")}
                >
                  <Icon name="clock" size={18}/>历史版本
                </Action>
                {anchor && <div className="library-menu-divider"/>}
                {(["md", "html"] as const).map((format) => (
                  <Action role="menuitem" tabIndex={anchor ? -1 : undefined}
                    key={format}
                    className={anchor ? "library-menu-action" : "sheet-action plain"}
                    disabled={busy}
                    onClick={() =>
                      void run(async () => {
                        const warnings = await exportDocument(
                          visibleDoc,
                          format,
                        )
                        if (warnings.length) notify(warnings.join("；"))
                        if(anchor)onClose()
                      })
                    }
                  >
                    <Icon name={format === "md" ? "exportMarkdown" : "exportHtml"} size={18}/>导出 {format === "md" ? "Markdown" : "HTML"}
                  </Action>
                ))}
                <Action role="menuitem" tabIndex={anchor ? -1 : undefined}
                  className={anchor ? "library-menu-action" : "sheet-action plain"}
                  onClick={() =>
                    void run(async () => {
                      await printNote(visibleDoc)
                      onClose()
                    })
                  }
                >
                  <Icon name="exportPdf" size={18}/>打印 / 导出 PDF
                </Action>
                <div className={anchor ? "library-menu-divider" : "document-action-divider"} role="separator"/>
                <Action role="menuitem" tabIndex={anchor ? -1 : undefined}
                  className={anchor ? "library-menu-action danger" : "sheet-action plain danger document-delete-menu-item"}
                  onClick={() => setPanel("delete")}
                >
                  {anchor ? <LibraryMenuIcon name="trash"/> : <Icon name="trash" size={18}/>}{visibleDoc.presentation === "memo" ? "删除小记" : "删除笔记"}
                </Action>
              </>
            )}
            {panel === "delete" && (
              <>
                <p>删除后可在回收站恢复。</p>

              </>
            )}
            {panel === "move" &&
              (details.data?.libraries ?? []).map((l) => (
                <Action
                  key={l.id}
                  className="sheet-action plain"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await repo.moveDocument(id, l.id)
                      onClose()
                    })
                  }
                >
                  {l.name}
                </Action>
              ))}
            {panel === "tags" && (
              <>
                <Input
                  className="field-input"
                  value={tags}
                  onChange={(e) => setTags(e.target.value)}
                  placeholder="用逗号分隔标签"
                />

              </>
            )}
            {panel === "history" &&
              (details.data?.history ?? []).map((h) => (
                <Action
                  className="sheet-action plain"
                  key={h.revision}
                  disabled={busy}
                  onClick={() => {setRestoreRevision(h.revision);setPanel('restore');}}

                >
                  <span>
                    版本 {h.revision} · {h.title || "无标题笔记"}
                  </span>
                  <small>{documentDate(h.created_at)}</small>
                </Action>
              ))}
            {panel === "restore" && <p>恢复版本 {restoreRevision}？当前正文保留在历史中，已发布版本不变。</p>}
          </div>
        </>
      )}
    </DocumentActionSurface>
  )
}

function DocumentActionSurface({anchor,dropdown,...props}: React.ComponentProps<typeof Sheet> & {anchor?:HTMLElement|null;dropdown:boolean}) {
  return anchor && dropdown ? <LibraryDropdown closeOnAction={false} anchor={anchor} title={props.title} onClose={props.onClose}>{props.children}</LibraryDropdown> : <Sheet {...props}/>
}
