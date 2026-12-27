import type { NoteActivity } from "@yumo/core/storage/DocumentRepository.ts"
import type { useNoteActivity } from "../services/paging"
import { ListTime, TodayLabel } from "./ListTime"
import { DelayedStatus } from "./DelayedStatus"
import { shortcutLabel } from "../services/shortcuts"
import { InkIllustration, type IllustrationScene } from "./InkIllustration"
import { Icon } from "./Icon"
import type { IconName } from "../services/ink"
import {LibraryComposer} from './LibraryComposer'
import { LibraryMark } from "./LibraryMark"
import {homeActionIcons} from '../services/homeActionIcons'
import {Tabs, Tooltip as HeroTooltip} from '@heroui/react'
import {PresenceModal as Modal} from "./ModalPresence"
import { avatarColorStyle } from "../services/avatar"
import {Dropdown} from './ui/action-menu'
import {ContentPopover as Popover} from './ui/popover'
import {MemoTags} from './MemoTags'
import {TagInput} from './TagInput'
import { Checkbox } from "./ui/checkbox"
import { Badge } from "./ui/badge"
import { Button } from "./ui/button"
import { Switch } from "./ui/switch"
import { RadioGroup, RadioGroupItem } from "./ui/radio-group"
import { Card } from "./ui/card"
import { Tooltip, TooltipProvider, TooltipTrigger, TooltipContent } from "./ui/tooltip"
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator } from "./ui/dropdown-menu"
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group"
import { type ComponentProps, Children, isValidElement, cloneElement, Fragment, useId } from "react"
import { Label } from "@/components/ui/label"
import { Input } from "@/components/ui/input"
import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type RefObject,
} from "react"


type Screen = "home" | "memos" | "ai" | "profile" | "library" | "article" | "search" | "compose" | "libraries" | "setting" | "account"

function Action({ label, className, variant = "ghost", children, ...props }: ComponentProps<typeof Button> & { label?: string }) {
  const menuAction = className?.split(" ").includes("sheet-action")
  const hasIcon = Children.toArray(children).some(child => isValidElement(child) && child.type === Icon)
  return <Button type="button" variant={variant} aria-label={label} className={className || undefined} {...props}>{menuAction && !hasIcon && <Icon name={className?.includes("danger") ? "trash" : "file"} size={18}/>}{children}</Button>
}

type KnowledgeBase = {
  cover?: string
  id: string | number
  title: string
  desc: string
  count: number
  updatedAt: number
  symbol: string
}

function TopBar({
  title,
  onBack,
  trailing,
}: {
  title?: string
  onBack?: () => void
  trailing?: ReactNode
}) {
  return (
    <header className="topbar">
      <div className="topbar-side">
        {onBack && (
          <Action className="icon-button" label="返回" onClick={onBack}>
            <Icon name="back" />
          </Action>
        )}
      </div>
      {title ? <h1 className="topbar-title">{title}</h1> : <span aria-hidden="true"/>}
      <div className="topbar-side end">{trailing}</div>
    </header>
  )
}

type TabIconName = "home" | "memoNav" | "ai" | "search" | "user" | "plus"

function TabIcon({name}: {name: TabIconName}) { return <Icon name={name} size={20}/> }

// Desktop: the bottom tab bar stands upright as a left rail. Inner pages keep their parent tab highlighted.
const tabOwner: Partial<Record<Screen, Screen>> = {
  libraries: "home",
  library: "home",
  article: "memos",
  compose: "memos",
  setting: "profile",
  account: "profile",
}

// Collapsed navigation uses Radix tooltips and keyboard-accessible menus.
function RailFly({
  children,
  menu,
  wide = false,
}: {
  children: ReactNode
  menu: ReactNode
  wide?: boolean
}) {
  if (wide) return <DropdownMenu><DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
    <DropdownMenuContent side="right" align="start" className="rail-dropdown">
      {menuItems(menu)}
    </DropdownMenuContent></DropdownMenu>
  return <TooltipProvider delayDuration={250}><Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger>
    {/* Leave room for the rail gutter and resize grip. */}
    <TooltipContent side="right" sideOffset={32}>{menu}</TooltipContent>
  </Tooltip></TooltipProvider>
}

// Keep composed navigation rows while giving every menu action roving focus.
function menuItems(node: ReactNode): ReactNode {
  return Children.map(node, child => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return child
    if (child.type === Action) return <DropdownMenuItem asChild>{child}</DropdownMenuItem>
    if (child.type === Fragment) return menuItems(child.props.children)
    if (child.props.children) return cloneElement(child, {}, menuItems(child.props.children))
    return child
  })
}

function SideNav({
  current,
  libraries,
  activeLibraryId,
  collapsed,
  onChange,
  onOpenLibrary,
  onCompose,
  onMemo,
  onLibrary,
}: {
  current: Screen
  libraries: KnowledgeBase[]
  activeLibraryId?: string | number
  collapsed: boolean
  onChange: (value: Screen) => void
  onOpenLibrary: (library: KnowledgeBase) => void
  onCompose: () => void
  onMemo: () => void
  onLibrary: () => void
}) {
  const active = tabOwner[current] ?? current
  const items: { screen: Screen ; icon: TabIconName ; label: string }[] = [
    { screen: "home", icon: "home", label: "开始" },
    { screen: "memos", icon: "memoNav", label: "小记" },
    { screen: "ai", icon: "ai", label: "AI 对话" },
    { screen: "profile", icon: "user", label: "我的" },
  ]
  const isActive = (screen: Screen) =>
    screen === "profile"
      ? active === "profile"
      : active === screen && current !== "library" && current !== "libraries"
  const createItems: { icon: IconName ; label: string ; onClick: () => void }[] = [
    { icon: "file", label: "新建笔记", onClick: onCompose },
    { icon: "memo", label: "写小记", onClick: onMemo },
    { icon: "folder", label: "新建知识库", onClick: onLibrary },
  ]
  const selectedLibraryId = current === "library" ? activeLibraryId : undefined
  const libraryRows = libraries.map(library => (
    <Action
      className={`side-library ${selectedLibraryId === library.id ? "active" : ""}`}
      key={library.id}
      onClick={() => onOpenLibrary(library)}
    >
      <LibraryMark id={library.id} cover={library.cover} size={18}/>
      <span className="side-library-name" aria-current={selectedLibraryId === library.id ? "page" : undefined}>{library.title}</span>
      <Icon name="chevron" size={13}/>
    </Action>
  ))

  const logo = (
    <button type="button" className="side-home" aria-label="回到主页" onClick={() => onChange("home")}>
      <img alt="浮光笔记" className="side-logo" src="/sidebar-logo.svg" draggable={false} />
    </button>
  )
  return (
    <aside className={`side-rail figma-side${collapsed ? " collapsed" : ""}`}>
      <div className="side-brand">
        {logo}
        <div className="side-tools side-brand-tools" inert={collapsed}>
          <Action
            className={`side-search ${current === "search" ? "active" : ""}`}
            label={`搜索（${shortcutLabel("⌘ K")}）`}
            onClick={() => onChange("search")}
          >
            <Icon name="search" size={18} />
          </Action>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Action className="side-plus" label="新建"><Icon name="plus" size={18}/></Action></DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="rail-dropdown">
              {createItems.map(item => <DropdownMenuItem key={item.label} onSelect={item.onClick}><Icon name={item.icon} size={17}/>{item.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <nav className="side-menu" aria-label="主要导航">
        {items.map(item => (
          <HeroTooltip key={item.screen} isDisabled={!collapsed} delay={300}>
            <Action
              className={`side-link ${isActive(item.screen) ? "active" : ""}`}
              label={item.label}
              onClick={() => onChange(item.screen)}
            >
              <TabIcon name={item.icon} />
              <span className="side-link-label" aria-hidden="true">{item.label}</span>
            </Action>
            <HeroTooltip.Content placement="right" offset={32}>{item.label}</HeroTooltip.Content>
          </HeroTooltip>
        ))}
      </nav>
      {collapsed ? <>
        <div className="rail-group">
          <RailFly
            menu={
              <span>
                搜索 <kbd>{shortcutLabel("⌘ K")}</kbd>
              </span>
            }
          >
            <Action
              className={`rail-button ${current === "search" ? "active" : ""}`}
              label="搜索"
              onClick={() => onChange("search")}
            >
              <Icon name="search" size={19} />
            </Action>
          </RailFly>
          <RailFly
            wide
            menu={
              <>
                <div className="rail-pop-title">新建</div>
                {createItems.map((item) => (
                  <Action
                    className="float-menu-item"
                    key={item.label}
                    onClick={item.onClick}
                  >
                    <Icon name={item.icon} size={17} />
                    {item.label}
                  </Action>
                ))}
              </>
            }
          >
            <Action className="rail-button rail-plus" label="新建">
              <Icon name="plus" size={19} />
            </Action>
          </RailFly>
        </div>
        <div className="rail-group">
          <RailFly
            wide
            menu={
              <>
                <Action
                  className="rail-pop-title link"
                  onClick={() => onChange("libraries")}
                >
                  知识库
                  <Icon name="chevron" size={13} />
                </Action>
                <div className="rail-pop-list">
                  {libraries.length ? (
                    libraryRows
                  ) : (
                    <span className="side-empty">还没有知识库</span>
                  )}
                </div>
              </>
            }
          >
            <Action
              className={`rail-button ${
                current === "library" || current === "libraries" ? "active" : ""
              }`}
              label="知识库"
            >
              <Icon name="book" size={20} />
            </Action>
          </RailFly>
        </div>
      </> : (
        <div className="side-section">
          <div className="side-library-heading">
            <Action className={`side-section-head ${current === "libraries" ? "active" : ""}`}
              aria-current={current === "libraries" ? "page" : undefined} onClick={() => onChange("libraries")}>
              <span>知识库</span>
            </Action>
            <Action className="side-add-library" label="新建知识库" onClick={onLibrary}><Icon name="plus" size={16}/></Action>
          </div>
          <div className="side-libraries">
            {libraries.length === 0 && <span className="side-empty">还没有知识库</span>}
            {libraryRows}
          </div>
        </div>
      )}
    </aside>
  )
}

function PageHeader({
  title,
  trailing,
}: {
  title: string
  trailing?: ReactNode
}) {
  return (
    <header className="home-topbar">
      <div className="home-brand">
        <h1>{title}</h1>
      </div>
      {trailing && <div className="header-actions">{trailing}</div>}
    </header>
  )
}

function EmptyState({
  icon,
  title,
  desc,
  action,
  className = "",
}: {
  icon: IllustrationScene
  title: string
  desc?: string
  action?: { label: string ; icon?: IconName ; onClick: () => void }
  className?: string
}) {
  return (
    <div className={`memo-empty app-empty filtered ${className}`}>
      <InkIllustration scene={icon}/>
      <strong>{title}</strong>
      {desc && <small>{desc}</small>}
      {action && (
        <Action variant="default" className="empty-action" onClick={action.onClick}>
          <Icon name={action.icon ?? "plus"} size={15} />
          {action.label}
        </Action>
      )}
    </div>
  )
}

function LibraryCollection({ libraries, layout, onOpen }: {
  libraries: KnowledgeBase[]
  layout: LibraryLayout
  onOpen: (library: KnowledgeBase) => void
}) {
  return (
    <div className={`collection-items ${layout}`}>
      {libraries.map((library) => {
        return (
        <Action className="collection-item" key={library.id}
          label={`打开知识库：${library.title}`} onClick={() => onOpen(library)}>
          <span className="collection-icon"><LibraryMark id={library.id} cover={library.cover}/></span>
          <span className="collection-copy">
            <strong className="collection-name">{library.title}</strong>
            {library.desc.trim() && <span className="collection-description">{library.desc}</span>}
          </span>
          <span className="collection-meta">{library.count} 篇笔记 · <ListTime value={library.updatedAt}/> 更新</span>
          {layout === "list" && <Icon name="chevron" size={14} />}
        </Action>
      )})}
    </div>
  )
}

function AllLibraries({ libraries, layout, sort, onOpen, onLayout, onSort, onCreate }: {
  libraries: KnowledgeBase[]
  layout: LibraryLayout
  sort: string
  onOpen: (library: KnowledgeBase) => void
  onLayout: (layout: LibraryLayout) => void
  onSort: (sort: string) => void
  onCreate: () => void
}) {
  return (
    <main className="page libraries-page">
      <header className="libraries-heading">
        <h1>全部知识库</h1>
        <Dropdown trigger={['click']} menu={{ selectable: true, selectedKeys: [sort],
          items: ["最近更新", "名称", "笔记数量"].map(label => ({key: label, label})),
          onClick: ({key}) => onSort(key) }}>
          <Action className="collection-sort" variant="outline" label={`排序方式：${sort}`}><span className="sort-chevron"><Icon name="chevron" size={16}/></span>{sort}</Action>
        </Dropdown>
        <ToggleGroup type="single" value={layout} onValueChange={value => onLayout(value as LibraryLayout)} className="collection-switch" aria-label="知识库视图">
          <ToggleGroupItem value="list" aria-label="列表视图"><Icon name="list" size={16}/></ToggleGroupItem>
          <ToggleGroupItem value="grid" aria-label="平铺视图"><Icon name="grid" size={16}/></ToggleGroupItem>
        </ToggleGroup>
        <Action className="collection-create" variant="ghost" onClick={onCreate}><Icon name="newLibrary" size={18}/>新建知识库</Action>
      </header>
      <section aria-label="知识库列表">
        {libraries.length ? <LibraryCollection layout={layout} libraries={libraries} onOpen={onOpen}/> : <p className="collection-empty"><InkIllustration scene="folder"/>还没有知识库</p>}
      </section>
    </main>
  )
}

const docTabs = [
  { key: "edited", label: "最近编辑", empty: "暂无笔记", hint: "新建一篇笔记，在这里继续编辑。" },
  { key: "viewed", label: "最近浏览", empty: "暂无浏览记录", hint: "打开过的笔记会显示在这里。" },
  { key: "pinned", label: "已置顶", empty: "暂无置顶笔记", hint: "在目录或笔记的更多菜单中选择「置顶」。" },
] as const

function Home({
  onSearch, activeTab, libraries, libraryId, documents, onLibrary, onTab, onArticle, onCreate, onCompose, onMemo,
}: {
  onSearch(): void
  activeTab: NoteActivity
  documents: ReturnType<typeof useNoteActivity>
  onTab(tab: NoteActivity): void
  libraries: KnowledgeBase[]
  libraryId?: string
  onLibrary(id?: string): void
  onArticle(id: string): void
  onCreate(): void
  onCompose(): void
  onMemo(): void
}) {
  const byId = new Map(libraries.map(library => [String(library.id), library]))
  const selected = libraryId ? byId.get(libraryId) : undefined
  const quick = [
    { icon: homeActionIcons.note, title: "新建笔记", onClick: libraries.length ? onCompose : onCreate },
    { icon: homeActionIcons.memo, title: "写小记", onClick: onMemo },
    { icon: homeActionIcons.library, title: "新建知识库", onClick: onCreate },
  ]
  return (
    <main className="page home-page start-page" aria-label="开始">
      <header className="start-heading">
        <TodayLabel/>
        <button className="start-search" type="button" onClick={onSearch} aria-label="搜索笔记">
          <Icon name="search" size={16}/><span className="start-search-label">搜索笔记…</span><kbd>{shortcutLabel("⌘ K")}</kbd>
        </button>
      </header>
      <section className="quick-grid" aria-label="快速开始">
        {quick.map(item => (
          <button key={item.title} className="home-quick-action" type="button" onClick={item.onClick}>
            <span className="quick-tile" aria-hidden="true">
              <span className="quick-icon" style={{maskImage:`url("${item.icon}")`}}/>
            </span>
            <strong>{item.title}</strong>
          </button>
        ))}
      </section>
      <section className="docs-section" aria-label="文档">
        <Tabs selectedKey={activeTab} onSelectionChange={key => onTab(key as NoteActivity)} className="home-document-tabs">
          <header className="docs-heading">
            <Tabs.ListContainer>
              <Tabs.List aria-label="文档范围">
                {docTabs.map(item => <Tabs.Tab id={item.key} key={item.key}>{item.label}</Tabs.Tab>)}
              </Tabs.List>
            </Tabs.ListContainer>
            <Dropdown className="home-library-menu" menu={{
              "aria-label": "筛选知识库", selectable: true, selectedKeys: [libraryId ? "lib-" + libraryId : "all"],
              items: [
                { key: "all", label: "全部知识库", icon: <Icon name="book" size={16}/> },
                ...libraries.map(l => ({key:"lib-" + l.id, label:l.title, icon:<LibraryMark id={l.id} cover={l.cover} size={16}/> })),
              ],
              onClick: ({key}) => onLibrary(key === "all" ? undefined : key.slice(4)),
            }}>
              <Action className="home-library-filter" label={`筛选知识库，当前为${selected?.title ?? "全部知识库"}`}>
                {selected && <LibraryMark id={selected.id} cover={selected.cover} size={16}/>}
                <span className="filter-name">{selected?.title ?? "全部知识库"}</span>
                <span className="sort-chevron"><Icon name="chevron" size={14}/></span>
              </Action>
            </Dropdown>
          </header>
          {docTabs.map(item => <Tabs.Panel id={item.key} key={item.key} className="home-document-panel">
            {item.key === activeTab && <>
              {documents.loading && <DelayedStatus className="inline-status">正在加载笔记…</DelayedStatus>}
              {documents.error && <p className="inline-error">{documents.error}</p>}
              {!documents.loading && !documents.error && !documents.items.length &&
                <EmptyState icon={item.key === "viewed" ? "clock" : "file"}
                  title={selected ? "此知识库" + item.empty : item.empty} desc={item.hint}
                  action={selected ? {label:"清除筛选", icon:"close", onClick:()=>onLibrary()} : undefined}/>}
              <div className="docs-list">
                {documents.items.map(doc => {
                  const library = byId.get(doc.libraryId)
                  return <Action className="doc-row" key={doc.id} onClick={() => onArticle(doc.id)}>
                    <Icon name="file" size={18}/>
                    <strong title={doc.title}>{doc.title || "无标题笔记"}</strong>
                    <span className="doc-library" title={library?.title}>
                      {library && <span>{library.title}</span>}
                    </span>
                    <ListTime value={doc.time}/>
                  </Action>
                })}
              </div>
              {documents.hasMore && <Action className="load-more" onClick={() => void documents.more()}>加载更多</Action>}
            </>}
          </Tabs.Panel>)}
        </Tabs>
      </section>
    </main>
  )
}

export const settingTitles: Record<SettingId, string> = {
  s3: "S3 同步",
  webdav: "WebDAV 同步",
  appearance: "外观与主题",
  storage: "存储位置",
  transfer: "导入与导出",
  backup: "备份与恢复",
  trash: "回收站",
  preferences: "偏好设置",
  access: "访问密码",
  mcp: "笔记 MCP",
  help: "帮助与反馈",
  about: "关于浮光笔记",
}

const settingGroups: {
  title: string
  items: { id: SettingId ; icon: IconName ; title: string ; value?: string }[]
}[] = [
  {
    title: "同步",
    items: [
      { id: "s3", icon: "cloud", title: settingTitles.s3, value: "未配置" },
      { id: "webdav", icon: "server", title: settingTitles.webdav, value: "未配置" },
    ],
  },
  {
    title: "数据",
    items: [
      {
        id: "appearance",
        icon: "moon",
        title: settingTitles.appearance,
        value: "跟随系统",
      },
      { id: "storage", icon: "folder", title: settingTitles.storage },
      { id: "transfer", icon: "export", title: settingTitles.transfer },
      { id: "backup", icon: "archive", title: settingTitles.backup },
      { id: "trash", icon: "trash", title: settingTitles.trash, value: undefined },
    ],
  },
  {
    title: "通用",
    items: [
      { id: "preferences", icon: "settings", title: settingTitles.preferences },
      { id: "access", icon: "shield", title: settingTitles.access },
      { id: "mcp", icon: "link", title: settingTitles.mcp },
      { id: "help", icon: "help", title: settingTitles.help },
      { id: "about", icon: "info", title: settingTitles.about, value: "1.0.0" },
    ],
  },
]

export function SettingsNav({ current, back, account, open }: {
  current: SettingId | "account"
  back(): void
  account(): void
  open(id: SettingId): void
}) {
  return <nav className="settings-nav" aria-label="设置导航">
    <button type="button" onClick={back}><Icon name="back" size={17}/>我的</button>
    <button type="button" onClick={account} aria-current={current === "account" ? "page" : undefined}>
      <Icon name="user" size={17}/>个人信息
    </button>
    {settingGroups.map(group => <section key={group.title}>
      <h2>{group.title}</h2>
      {group.items.map(item => <button key={item.id} type="button"
        aria-current={current === item.id ? "page" : undefined}
        onClick={() => open(item.id)}>
        <Icon name={item.icon} size={17}/>{item.title}
      </button>)}
    </section>)}
  </nav>
}

function Profile({
  syncLabels,
  themeLabel,
  account,
  libraryCount,
  memoCount,
  words,
  days,
  activity,
  onOpenSetting,
  onOpenAccount,
}: {
  syncLabels: Record<string, string>
  words: number
  days: number
  activity: number[]
  themeLabel: string
  account: Account
  libraryCount: number
  memoCount: number
  onOpenSetting: (id: SettingId) => void
  onOpenAccount: () => void
}) {
  const settingValue = (id: SettingId, value?: string) =>
    id === "s3" || id === "webdav"
      ? (syncLabels[id] ?? "未配置")
      : id === "appearance"
        ? themeLabel
        : id === "trash"
          ? undefined
          : value
  return (
    <main className="page home-page profile-page">
      <PageHeader title="我的" />
      <section className="profile-overview">
        <Action
          className="profile-card"
          label="查看个人信息"
          onClick={onOpenAccount}
        >
          <span className={`profile-avatar avatar-${account.tone}`} style={avatarColorStyle(account)}>
            {account.name.slice(0, 1)}
          </span>
          <span className="profile-copy">
            <strong>{account.name}</strong>
            <small>{`已记录 ${days} 天`}</small>
          </span>
          <Icon name="chevron" size={17} />
        </Action>
        <div className="profile-stats" aria-label="数据统计">
          <div>
            <strong>{words}</strong>
            <span>总字数</span>
          </div>
          <div>
            <strong>{days}</strong>
            <span>记录天数</span>
          </div>
          <div>
            <strong>{libraryCount}</strong>
            <span>知识库</span>
          </div>
          <div>
            <strong>{memoCount}</strong>
            <span>小记</span>
          </div>
        </div>
      </section>

      <Card className="profile-panel activity-panel">
        <div className="panel-head">
          <strong>写作活跃度</strong>
          <span>
            {`近四周 ${activity.filter(Boolean).length} 天`}
          </span>
        </div>
        <div className="heatmap" aria-label="本月写作活跃度">
          {activity.map((level, index) => (
            <i className={`level-${level}`} key={index} />
          ))}
        </div>
        <div className="heatmap-labels">
          <span>4 周前</span>
          <span className="heatmap-legend">
            少<i className="level-0" />
            <i className="level-1" />
            <i className="level-2" />
            <i className="level-3" />多
          </span>
        </div>
      </Card>

      <div className="profile-links">
        {settingGroups.map((group) => (
          <section aria-label={group.title} key={group.title}>
            <div className="settings-group-title">{group.title}</div>
            <Card className="profile-panel settings-group">
              {group.items.map((item) => (
                <div className="profile-setting-item" key={item.id}>
                <Action
                  className="setting-row"
                  onClick={() => onOpenSetting(item.id)}
                >
                  <span className="setting-icon">
                    <Icon name={item.icon} size={20} />
                  </span>
                  <strong>{item.title}</strong>
                  {settingValue(item.id, item.value) && (
                    <span className="setting-value">
                      {settingValue(item.id, item.value)}
                    </span>
                  )}
                  <Icon name="chevron" size={15} />
                </Action>
                </div>
              ))}
            </Card>
          </section>
        ))}
      </div>
      <div className="page-spacer" />
    </main>
  )
}

type ToolAction = { wrap: [string, string] } | { line: string } | {
  insert: string
}

type EditorTool = {
  icon: IconName
  label: string
  keys?: string
  code?: string
  shift?: boolean
  alt?: boolean
  action: ToolAction
}

const toolGroups: { name: string ; tools: EditorTool[] }[] = [
  {
    name: "文本",
    tools: [
      {
        icon: "h1",
        label: "一级标题",
        keys: "⌘ ⌥ 1",
        code: "Digit1",
        alt: true,
        action: { line: "# " },
      },
      {
        icon: "h2",
        label: "二级标题",
        keys: "⌘ ⌥ 2",
        code: "Digit2",
        alt: true,
        action: { line: "## " },
      },
      {
        icon: "bold",
        label: "加粗",
        keys: "⌘ B",
        code: "KeyB",
        action: { wrap: ["**", "**"] },
      },
      {
        icon: "italic",
        label: "斜体",
        keys: "⌘ I",
        code: "KeyI",
        action: { wrap: ["*", "*"] },
      },
      {
        icon: "strike",
        label: "删除线",
        keys: "⌘ ⇧ X",
        code: "KeyX",
        shift: true,
        action: { wrap: ["~~", "~~"] },
      },
    ],
  },
  {
    name: "段落",
    tools: [
      {
        icon: "bullets",
        label: "无序列表",
        keys: "⌘ ⇧ 8",
        code: "Digit8",
        shift: true,
        action: { line: "- " },
      },
      {
        icon: "numbers",
        label: "有序列表",
        keys: "⌘ ⇧ 7",
        code: "Digit7",
        shift: true,
        action: { line: "1. " },
      },
      {
        icon: "todo",
        label: "待办",
        keys: "⌘ ⇧ 9",
        code: "Digit9",
        shift: true,
        action: { line: "- [ ] " },
      },
      {
        icon: "quote",
        label: "引用",
        keys: "⌘ ⇧ .",
        code: "Period",
        shift: true,
        action: { line: "> " },
      },
    ],
  },
  {
    name: "插入",
    tools: [
      {
        icon: "image",
        label: "图片",
        action: { insert: "![图片描述](https://)" },
      },
      {
        icon: "link",
        label: "链接",
        keys: "⌘ K",
        code: "KeyK",
        action: { wrap: ["[", "](https://)"] },
      },
      {
        icon: "code",
        label: "代码块",
        keys: "⌘ ⌥ C",
        code: "KeyC",
        alt: true,
        action: { wrap: ["```\n", "\n```"] },
      },
      {
        icon: "table",
        label: "表格",
        action: { insert: "| 列 1 | 列 2 |\n| --- | --- |\n|  |  |" },
      },
      {
        icon: "divider",
        label: "分割线",
        keys: "⌘ ⇧ -",
        code: "Minus",
        shift: true,
        action: { insert: "---" },
      },
    ],
  },
]

type LibraryLayout = "list" | "grid"

type Memo = {
  id: string
  day: string
  time: string
  text: string
  tags: string[]
  pinned?: boolean
}

function MemoMenu({
  memo,
  rect,
  onClose,
  onPin,
  onEdit,
  onDelete,
}: {
  memo: Memo
  rect: DOMRect
  onClose: () => void
  onPin: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  return <DropdownMenu open onOpenChange={open => { if (!open) onClose() }}>
    <DropdownMenuTrigger asChild><span aria-hidden style={{position:"fixed",left:rect.left,top:rect.top,width:rect.width,height:rect.height,pointerEvents:"none"}} /></DropdownMenuTrigger>
    <DropdownMenuContent align="end" onCloseAutoFocus={event => event.preventDefault()}>
      <DropdownMenuItem onSelect={onPin}><Icon name="pin" size={17}/>{memo.pinned ? "取消置顶" : "置顶"}</DropdownMenuItem>
      <DropdownMenuItem onSelect={onEdit}><Icon name="edit" size={17}/>修改</DropdownMenuItem>
      <DropdownMenuSeparator/>
      <DropdownMenuItem variant="destructive" onSelect={onDelete}><Icon name="trash" size={17}/>删除</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}

function Sheet({
  title,
  closing,
  afterClose,
  onClose,
  onBack,
  actions,
  submit,
  busy,
  footer,
  className = "",
  kind = "default",
  width = kind === "default" ? 480 : 400,
  children,
}: {
  width?: number
  title: string
  closing: boolean
  afterClose?: () => void
  onClose: () => void
  onBack?: () => void
  actions?: ReactNode
  busy?: boolean
  submit?: ReactNode
  footer?: ReactNode
  className?: string
  kind?: "default" | "confirm" | "danger"
  children: ReactNode
}) {
  const controls = footer ?? (submit ? <>
    <Action variant="secondary" disabled={busy} onClick={onClose}>取消</Action>
    {submit}
  </> : null)
  return <Modal open={!closing} afterClose={afterClose} centered footer={controls} confirmLoading={busy} width={width} onCancel={onClose} destroyOnHidden className={`workspace-modal ${kind !== "default" ? "confirmation-modal" : ""} ${kind === "danger" ? "danger-confirmation" : ""} ${className}`} title={<span className="sheet-title-row">{onBack && <Action label="返回" onClick={onBack}><Icon name="back"/></Action>}{title}{actions}</span>}>
    <div className="sheet-body" key={title}>{children}</div>
  </Modal>
}

function useClosingState(onClose: () => void) {
  const [closing, setClosing] = useState(false)
  const completion = useRef<(() => void) | null>(null)
  const close = (after?: () => void) => {
    if (completion.current) return
    completion.current = after ?? onClose
    setClosing(true)
  }
  const afterClose = () => {
    const finish = completion.current
    completion.current = null
    finish?.()
  }
  return { closing, close, afterClose }
}

const MAX_TAG_LENGTH = 12

// Inline tag editor: selected tags as removable chips, a token input, and existing-tag suggestions.
function MemoTagEditor({
  tags,
  allTags,
  open,
  showTags = true,
  onChange,
}: {
  tags: string[]
  allTags: string[]
  open: boolean
  showTags?: boolean
  onChange: (tags: string[]) => void
}) {
  const [visible,setVisible]=useState(false)
  return <div className="memo-tag-bar">
    <Popover trigger="click" open={visible} onOpenChange={setVisible} placement="bottomLeft" className="tag-input-popover" dialogLabel="添加标签" content={<TagInput tags={tags} allTags={allTags} onChange={onChange}/>}>
      <Action className="tag-menu-trigger" label="添加标签"><Icon name="tag" size={16}/>添加标签</Action>
    </Popover>
    {showTags && <MemoTags tags={tags} onChange={onChange} prefix="#"/>}
  </div>
}

function HomeMenu({
  layout,
  onLayout,
  onClose,
  sort,
  onSort,
  libraries,
  onManage,
}: {
  layout: LibraryLayout
  onLayout: (v: LibraryLayout) => void
  onClose: () => void
  sort: string
  onSort: (v: string) => void
  libraries: KnowledgeBase[]
  onManage: (id: string) => void
}) {
  const { closing, close, afterClose } = useClosingState(onClose)
  const [panel, setPanel] = useState("main")
  return (
    <Sheet
      afterClose={afterClose}
      closing={closing}
      onClose={() => close()}
      onBack={panel === "main" ? undefined : () => setPanel("main")}
      title={
        panel === "sort"
          ? "排序方式"
          : panel === "manage"
            ? "管理知识库"
            : "知识库"
      }
    >
      {panel === "main" ? (
        <>
          <ToggleGroup type="single" value={layout} onValueChange={next => { if (next) onLayout(next as LibraryLayout) }} className="view-switch" aria-label="展示方式">
            <ToggleGroupItem value="list" className={layout === "list" ? "active" : ""}><Icon name="list" size={18}/>列表</ToggleGroupItem>
            <ToggleGroupItem value="grid" className={layout === "grid" ? "active" : ""}><Icon name="grid" size={17}/>平铺</ToggleGroupItem>
          </ToggleGroup>
          <div className="sheet-actions">
            <Action
              className="sheet-action plain"
              onClick={() => setPanel("sort")}
            >
              <Icon name="clock" size={20} />
              <span className="sheet-action-copy">
                <strong>排序方式</strong>
              </span>
              <Icon name="chevron" size={15} />
            </Action>
            <Action
              className="sheet-action plain"
              onClick={() => setPanel("manage")}
            >
              <Icon name="settings" size={20} />
              <span className="sheet-action-copy">
                <strong>管理知识库</strong>
              </span>
              <Icon name="chevron" size={15} />
            </Action>
          </div>
        </>
      ) : panel === "sort" ? (
        <ChoiceGroup
          value={sort}
          initial="最近更新"
          options={[
            { label: "最近更新" },
            { label: "名称" },
            { label: "笔记数量" },
          ]}
          onChange={onSort}
        />
      ) : (
        <div className="sheet-actions">
          {libraries.map((l) => (
            <Action
              className="sheet-action plain"
              key={l.id}
              onClick={() => close(() => onManage(String(l.id)))}
            >
              <Icon name="book" size={18}/>{l.title}
              <Icon name="chevron" size={15} />
            </Action>
          ))}
        </div>
      )}
    </Sheet>
  )
}

function TagFilterSheet({
  memos,
  selected,
  onChange,
  onClose,
}: {
  memos: Memo[]
  selected: string[]
  onChange: (tags: string[]) => void
  onClose: () => void
}) {
  const { closing, close, afterClose } = useClosingState(onClose)
  const tagId = useId()
  const counts = memos.reduce<Record<string, number>>((result, memo) => {
    memo.tags.forEach((tag) => {
      result[tag] = (result[tag] ?? 0) + 1
    })
    return result
  }, {})
  const tags = Object.entries(counts).sort((a, b) => b[1] - a[1])
  const toggle = (tag: string) =>
    onChange(
      selected.includes(tag)
        ? selected.filter((item) => item !== tag)
        : [...selected, tag],
    )
  return (
    <Sheet
      className="half filter-sheet"
      footer={<>
        <Action variant="secondary" disabled={!selected.length} onClick={() => onChange([])}>重置</Action>
        <Action variant="default" onClick={() => close()}>完成</Action>
      </>}
      afterClose={afterClose}
      closing={closing}
      onClose={() => close()}
      title="按标签筛选"
    >
      <div className="tag-list" role="group" aria-label="筛选标签">
        <Action className={`tag-row ${selected.length === 0 ? "selected" : ""}`} onClick={() => onChange([])}>
          <span className="tag-name">全部小记</span><span className="tag-count">{memos.length}</span>
        </Action>
        {tags.map(([tag, count], index) => <div className="tag-row" key={tag}>
          <Label className="tag-name" htmlFor={`${tagId}-${index}`}>#{tag}</Label>
          <span className="tag-count">{count}</span>
          <Checkbox id={`${tagId}-${index}`} checked={selected.includes(tag)} onCheckedChange={() => toggle(tag)}/>
        </div>)}
      </div>

    </Sheet>
  )
}

type SettingId = "access" | "s3" | "webdav" | "appearance" | "storage" | "transfer" | "backup" | "trash" | "preferences" | "mcp" | "help" | "about"

function Toggle({
  checked,
  disabled,
  onChange,
  label,
}: {
  checked: boolean
  disabled?: boolean
  onChange: (value: boolean) => void
  label: string
}) {
  return <Switch disabled={disabled} checked={checked} onCheckedChange={onChange} aria-label={label}/>
}

function SettingSection({
  title,
  footnote,
  children,
}: {
  title?: ReactNode
  footnote?: string
  children: ReactNode
}) {
  return (
    <section className="setting-section">
      {title && <div className="settings-group-title">{title}</div>}
      <Card className="profile-panel setting-panel">{children}</Card>
      {footnote && <p className="setting-footnote">{footnote}</p>}
    </section>
  )
}

function ChoiceGroup({
  options,
  initial,
  value: controlled,
  onChange,
}: {
  options: { label: string ; desc?: string ; preview?: "system" | "light" | "dark" }[]
  initial: string
  value?: string
  onChange?: (value: string) => void
}) {
  const [internal, setInternal] = useState(initial)
  const value = controlled ?? internal
  const setValue = (next: string) => {
    setInternal(next)
    onChange?.(next)
  }
  return <RadioGroup aria-label="主题模式" value={value} onValueChange={setValue} className="setting-choices">
    {options.map(option => <RadioGroupItem key={option.label} value={option.label}>
      {option.preview && <span aria-hidden="true" className="theme-preview" data-mode={option.preview}><i/><i/></span>}
      <strong>{option.label}</strong>{option.desc && <small>{option.desc}</small>}
    </RadioGroupItem>)}
  </RadioGroup>
}

type ConfirmRequest = {
  title: string
  message: string
  confirmLabel: string
  onConfirm: () => void
  icon?: IconName
}

function ConfirmDialog({
  request,
  onClose,
}: {
  request: ConfirmRequest
  onClose: () => void
}) {
  return <Modal open centered width={400} className="workspace-modal confirmation-modal danger-confirmation" title={request.title} onCancel={onClose} okText={request.confirmLabel} cancelText="取消" okButtonProps={{danger:true}} onOk={()=>{request.onConfirm();onClose()}}><p>{request.message}</p></Modal>
}

type AvatarTone = "graphite" | "clay" | "sage" | "slate" | "sand" | "custom"

type Account = { name: string ; email?: string ; phone?: string ; tone: AvatarTone ; customColor?: string }

type ThemeMode = "light" | "dark" | "system"

export {
  SideNav,
  Home,
  Profile,
  AllLibraries,
  LibraryComposer,
  Sheet,
  Icon,
  Action,
  TopBar,
  PageHeader,
  EmptyState,
  SettingSection,
  Toggle,
  ChoiceGroup,
  ConfirmDialog,
  RailFly,
  toolGroups,
  MemoTagEditor,
  MemoMenu,
  TagFilterSheet,
  HomeMenu,
}
export type {
  Screen,
  KnowledgeBase,
  Account,
  SettingId,
  IconName,
  Memo,
  EditorTool,
  LibraryLayout,
  ThemeMode,
  ConfirmRequest,
}
