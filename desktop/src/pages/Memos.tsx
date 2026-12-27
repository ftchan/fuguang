import { useToday } from "../components/ListTime";
import { InkIllustration } from "../components/InkIllustration"
import { SearchField } from "@heroui/react";
import { dayRange, memoTime, monthStart } from "../services/memoCalendar";
import { MemoCalendar } from "../components/MemoCalendar";
import { DelayedStatus } from "../components/DelayedStatus";
import type { DocumentListOptions } from "@yumo/core/storage/DocumentRepository.ts";
import { compactMemoPreview } from "../services/memoPreview";
import { useMemoSearch } from "../services/useMemoSearch";
import {
  describeMemoFilter,
  toggleFilterTag,
} from "../services/memoFilter";
import { Dropdown } from "../components/ui/action-menu";
import { PresenceModal as Modal } from "../components/ModalPresence";
import { Checkbox } from "@/components/ui/checkbox";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Action, Icon } from "../components/Design";
import { MemoPaper } from "../components/MemoPaper";
import { MemoTags } from "../components/MemoTags";
import { MemoFilterPopover, MemoFilterTags } from "../components/MemoFilterPopover";
import { extensions } from "../components/RichDocument";
import { EditorContent, useEditor } from "@tiptap/react";
import type { ContentNode, Document } from "@yumo/core/domain/document.ts";
import { useDocuments } from "../services/paging";
import {
  repo,
  flushAll,
  documentDate,
  changed,
  useDataVersion,
  resolveAssets,
  withAssetUrls,
} from "../services/data";
import { useQuery } from "../services/hooks";

const memoScopes = [
  { name: "全部小记", icon: "memoNav", key: "all" },
  { name: "未完成待办", icon: "todo", key: "tasks" },
  { name: "已归档", icon: "archive", key: "archive" },
] as const;

export function Memos({
  visible = true,
  removedMemo,
  composeRequest,
  onComposeHandled,
  onMore,
  notify,
}: {
  visible?: boolean;
  composeRequest: number;
  removedMemo: { id: string } | null;
  onComposeHandled(): void;
  onMore(id: string): void;
  notify(s: string, undo?: () => Promise<void>): void;
}) {
  const [active, setActive] = useState<string | null>(null),
    [query, setQuery] = useState(""),
    [oldest, setOldest] = useState(false),
    [selectedTags, setSelectedTags] = useState<string[]>([]),
    [selecting, setSelecting] = useState(false),
    [selected, setSelected] = useState<string[]>([]),
    [scope, setScope] = useState<typeof memoScopes[number]["key"]>("all"),
    [day, setDay] = useState<Date | null>(null),
    [monthOverride, setMonth] = useState<Date | null>(null),
    [busy, setBusy] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [composing, setComposing] = useState(false);
  const searchQuery = useMemoSearch(query, composing);
  const dataVersion = useDataVersion(s => s.version);
  const feedRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!removedMemo) return;
    setActive((id) => (id === removedMemo.id ? null : id));
  }, [removedMemo]);
  useEffect(() => {
    if (!composeRequest) return;
    setActive(null);
    cancelSelection();
  }, [composeRequest]);
  const today = useToday();
  const month = monthOverride ?? monthStart(today);
  const archived = scope === "archive", pendingTasks = scope === "tasks";
  const options: DocumentListOptions = {
    presentation: "memo",
    query: searchQuery,
    archived,
    pendingTasks,
    pinnedFirst: true,
    memoRange: day ? dayRange(day) : undefined,
    order: oldest ? "oldest" : "recent",
    tags: selectedTags.length ? selectedTags : undefined,
  };
  const data = useDocuments(options, visible);
  const monthOptions = { ...options, memoRange: [month.getTime(), monthStart(month, 1).getTime()] as const };
  const times = useQuery(async () => visible ? repo.memoTimes(monthOptions) : [], [visible, monthOptions]);
  const [tagsOpen, setTagsOpen] = useState(false);
  const composerTags = useQuery(async () => visible ? repo.memoTags(false) : [], [visible]);
  const scopedTags = useQuery(async () => visible && scope !== "all" ? repo.memoTags(archived, pendingTasks) : [], [visible, scope]);
  const filterTags = scope === "all" ? composerTags : scopedTags;
  const counts = useQuery(async () => {
    if (!visible) return;
    const [all, tasks, archive] = await Promise.all([
      repo.count({ presentation: "memo" }), repo.pendingMemoTaskCount(),
      repo.count({ presentation: "memo", archived: true }),
    ]);
    return { all, tasks, archive };
  }, [visible]);
  const selectionVersion = useRef(0);
  const select = async (id: string) => {
    const version = selectionVersion.current;
    try {
      await flushAll();
      if (selectionVersion.current === version) setActive(id);
    } catch (e) {
      notify(String(e));
    }
  };
  const memoAction = async (doc: Document, action: string) => {
    if (action === "delete") { setDeleteId(doc.id); return; }
    try {
      await flushAll();
      if (action === "pin") await repo.metadata(doc.id, { pinned: !doc.pinned });
      else await repo.archiveMemos([doc.id], !archived);
      changed();
    } catch (e) { notify(String(e)); }
  };
  const deleteMemo = async () => {
    if (!deleteId || busy) return;
    setBusy(true);
    try {
      await flushAll();
      const id = deleteId;
      await repo.trashDocument(id);
      setDeleteId(null);
      setActive(current => current === id ? null : current);
      changed();
      notify("小记已删除", async () => { await repo.restoreDocument(id); changed(); });
    } catch (e) { notify(String(e)); }
    finally { setBusy(false); }
  };
  const [selectionTotal, setSelectionTotal] = useState(0);
  const allSelected = selectionTotal > 0 && selected.length === selectionTotal;
  const checkbox = (id: string) => selecting && (
    <Checkbox
      className="memo-hover-check visible"
      aria-label="选择小记"
      disabled={busy}
      checked={selected.includes(id)}
      onCheckedChange={checked => setSelected(ids => checked ? [...ids, id] : ids.filter(v => v !== id))}
    />
  );
  const archiveSelected = async () => {
    if (busy || !selected.length) return;
    setBusy(true);
    const version = selectionVersion.current;
    const ids = [...selected];
    try {
      await flushAll();
      if (version !== selectionVersion.current) return;
      await repo.archiveMemos(ids, !archived);
      cancelSelection();
      notify(`已${archived ? "取消归档" : "归档"} ${ids.length} 条小记`, async () => {
        await repo.archiveMemos(ids, archived);
        changed();
      });
      changed();
    } catch (e) {
      notify(String(e));
    } finally {
      setBusy(false);
    }
  };
  const selectAll = async () => {
    if (allSelected) {
      setSelected([]);
      return;
    }
    setBusy(true);
    const version = selectionVersion.current;
    try {
      const ids = await repo.ids(options);
      if (selectionVersion.current !== version) return;
      setSelected(ids);
      setSelectionTotal(ids.length);
    } catch (e) {
      if (version === selectionVersion.current) notify(String(e));
    } finally {
      setBusy(false);
    }
  };
  const cancelSelection = () => {
    selectionVersion.current++;
    setSelecting(false);
    setSelected(ids => ids.length ? [] : ids);
    setSelectionTotal(0);
  };
  const resetFilters = () => {
    setDay(null);
    setSelectedTags([]);
    setQuery("");
  };
  // Invalidate the old batch as soon as typing starts, before the debounced list reload.
  useLayoutEffect(() => {
    cancelSelection();
  }, [query, composing, searchQuery, selectedTags, day, scope, oldest, visible, removedMemo, dataVersion]);
  useEffect(() => {
    feedRef.current?.scrollTo(0, 0);
  }, [searchQuery, selectedTags, day, scope, oldest]);
  const selectionBar = selecting && (
    <header className="memo-selection-tools">
      <strong>已选 {selected.length} 项</strong>
      <div className="memo-selection-actions">
        <Action disabled={busy} onClick={() => void selectAll()}>{allSelected ? "全不选" : "全选"}</Action>
        <Action className="select-text" disabled={busy} onClick={cancelSelection}>取消</Action>
        <Action className="memo-archive-action" disabled={!selected.length || busy} onClick={() => void archiveSelected()}>
          {archived ? "取消归档" : "批量归档"}
        </Action>
      </div>
    </header>
  );
  const keyword = searchQuery.trim();
  const filterCount = Number(!!day) + selectedTags.length + Number(!!keyword);
  const filtered = filterCount > 0;
  const dayLabel = day?.toLocaleDateString("zh-CN", {
    year: day.getFullYear() === today.getFullYear() ? undefined : "numeric",
    month: "long", day: "numeric",
  });
  // The sidebar counts individual tasks, while the feed counts distinct memos.
  const needsCount = visible && data.hasMore && (pendingTasks || (archived && filtered));
  const matching = useQuery(async () => needsCount ? repo.count(options) : undefined, [needsCount ? options : null]);
  const resultCount = !data.hasMore ? data.items.length
    : archived && !filtered ? counts.data?.archive : matching.data;
  const filterTitle = [
    describeMemoFilter({ archived, tags: selectedTags }),
    pendingTasks && "未完成待办", day?.toLocaleDateString("zh-CN"),
  ].filter(Boolean).join(" · ");
  const canSelect = !data.items.some(item => item.id === active) && !busy && !composing && query === searchQuery && !data.loading && !!data.items.length;
  const beginSelection = () => {
    selectionVersion.current++;
    setActive(null);
    setTagsOpen(false);
    setSelecting(true);
    void selectAll();
  };
  const directory = (
    <div className="memo-directory">
      <MemoCalendar month={month} day={day} times={times.data ?? []}
        onMonth={value => { setMonth(value); setDay(null); }} onDay={setDay} />
      {times.error && <p className="inline-error">{times.error}</p>}
      <div className="memo-view-title">
        视图
        <Dropdown menu={{
          items: [
            { key: "recent", label: "最新优先", disabled: !oldest },
            { key: "oldest", label: "最早优先", disabled: oldest },
            { key: "select", label: "多选", disabled: !canSelect || selecting },
          ],
          onClick: ({ key }) => key === "select" ? beginSelection() : setOldest(key === "oldest"),
        }}>
          <Action label="小记视图选项"><Icon name="more" size={17}/></Action>
        </Dropdown>
      </div>
      <div className="memo-scopes" role="group" aria-label="小记状态">
        {memoScopes.map(item => (
          <Action key={item.key} className="memo-scope" aria-pressed={scope === item.key}
            onClick={() => {
              if (item.key !== scope) { setScope(item.key); resetFilters(); }
              setTagsOpen(false);
            }}>
            <Icon name={item.icon} size={17} />
            {item.name}<span>{counts.data?.[item.key]}</span>
          </Action>
        ))}
      </div>
      {counts.error && <p className="inline-error">{counts.error}</p>}
      {filterTags.error && <p className="inline-error">{filterTags.error}</p>}
      {(!!filterTags.data?.length || !!selectedTags.length) &&
        <MemoFilterTags key={scope} archived={archived} allTags={filterTags.data ?? []}
          selectedTags={selectedTags} onTagsChange={setSelectedTags} />}
    </div>
  );
  const filters = (
    <div className="memo-index-tools">
      <SearchField className="memo-search-field" aria-label="搜索小记" fullWidth value={query} onChange={setQuery}>
        <SearchField.Group>
          <SearchField.SearchIcon><span><Icon name="search" size={16}/></span></SearchField.SearchIcon>
          <SearchField.Input
            placeholder={archived ? "搜索已归档小记…" : "搜索小记…"}
            onCompositionStart={() => setComposing(true)}
            onCompositionEnd={() => setComposing(false)}
          />
          <SearchField.ClearButton aria-label="清除搜索"><Icon name="close" size={14}/></SearchField.ClearButton>
        </SearchField.Group>
      </SearchField>
      <div className="memo-compact-filter">
        <MemoFilterPopover
          open={tagsOpen}
          onOpenChange={setTagsOpen}
          content={directory}
        >
          <Action
            className={`docs-filter-button ${filtered || scope !== "all" ? "on" : ""}`}
            label={filterTitle}
            title={filterTitle}
            aria-expanded={tagsOpen}
          >
            <Icon name="filter" size={16} />
          </Action>
        </MemoFilterPopover>
      </div>
    </div>
  );
  // Retain filter state but release Tiptap and its flush registration while away.
  // The remounted composer reads the draft flushed before switching tabs.
  if (!visible) return null;
  return (
    <main className="page memo-stream-page">
      <aside className="memo-list-controls" aria-label="小记筛选">
        {filters}
        {directory}
      </aside>
      <section className="memo-list-panel" aria-label="小记列表">
        <section className="memo-record-panel" aria-label="写小记">
          <MemoPaper variant="docked"
            onFocusRequested={composeRequest ? onComposeHandled : undefined}
            allTags={composerTags.data?.map((t) => t.tag) ?? []}
            notify={notify}
            onPublished={() => {
              resetFilters();
              setMonth(null);
              setScope("all");
              feedRef.current?.scrollTo({ top: 0, behavior: "smooth" });
            }}
          />
        </section>
        {scope !== "all" && !selecting && (!!data.items.length || filtered) && (
          <header className="memo-head-inner">
            <strong>{archived ? "已归档" : "未完成待办"}</strong>
            {!data.loading && resultCount != null && <span>{resultCount} 条</span>}
            <div className="memo-head-tools">
              <Dropdown
                trigger={["click"]}
                menu={{
                  selectable: true,
                  selectedKeys: [oldest ? "oldest" : "recent"],
                  items: [
                    { key: "recent", label: "最新优先" },
                    { key: "oldest", label: "最早优先" },
                  ],
                  onClick: ({ key }) => setOldest(key === "oldest"),
                }}
              >
                <Action className="docs-filter-button memo-sort-button" label="小记排序" title={oldest ? "当前最早优先" : "当前最新优先"}>
                  {oldest ? "最早优先" : "最新优先"}<span className="sort-chevron"><Icon name="chevron" size={14} /></span>
                </Action>
              </Dropdown>
              <Action className="memo-select-button" label="选择小记" disabled={!canSelect} onClick={beginSelection}>
                <Icon name="todo" size={18}/>多选
              </Action>
            </div>
          </header>
        )}
        {selectionBar}
        {filtered && !selecting && (
          <div className="memo-active-filters" role="region" aria-label="当前筛选条件">
            <div className="memo-active-filter-pills">
              {day && <Action className="memo-active-filter-pill" label="清除日期筛选" onClick={() => setDay(null)}>
                <Icon name="date" size={15}/>{dayLabel}<Icon name="close" size={12}/>
              </Action>}
              {selectedTags.map((tagName) => (
                <Action
                  key={tagName}
                  className="memo-active-filter-pill"
                  label={`移除标签筛选：#${tagName}`}
                  onClick={() => setSelectedTags((current) => current.filter((item) => item !== tagName))}
                >
                  <span>#{tagName}</span>
                  <Icon name="close" size={11} />
                </Action>
              ))}
              {keyword && <Action className="memo-active-filter-pill" label={`清除搜索：${keyword}`} onClick={() => setQuery("")}>
                <Icon name="search" size={15}/><span>{keyword}</span><Icon name="close" size={12}/>
              </Action>}
            </div>
            {filterCount > 1 && <Action className="memo-active-filter-reset" onClick={resetFilters}>
              清除全部
            </Action>}
          </div>
        )}
        <div className="memo-stream-scroll" ref={feedRef}>
          <div className="memo-stream-feed">
            {data.error && <p className="inline-error">{data.error}</p>}
            {data.loading && <DelayedStatus key={day?.getTime()} className="inline-status">正在加载…</DelayedStatus>}
            {data.items.map((doc) => (
              <article
                key={doc.id}
                className={`memo-stream-entry ${selected.includes(doc.id) ? "selected" : ""}`}
              >
                {active === doc.id ? (
                  <div className="memo-inline-editor">
                    <MemoInlineEditor doc={doc} allTags={composerTags.data?.map(t => t.tag) ?? []} notify={notify} onUpdated={() => setActive(null)} />
                  </div>
                ) : <div className={`memo-stream-card ${doc.pinned ? "is-pinned" : ""} ${selecting ? "is-selecting" : ""}`}>
                  <header className="memo-card-header">
                    {checkbox(doc.id)}
                    <time className="memo-card-time" dateTime={new Date(doc.updatedAt).toISOString()} title={documentDate(doc.updatedAt)}>
                      {memoTime(doc.updatedAt, today)}
                    </time>
                    <div className="memo-stream-card-tools">
                      {doc.pinned && <Icon name="pin" size={15}/>}
                      {archived && <Action className="memo-unarchive" disabled={busy} onClick={() => void memoAction(doc, "archive")}>
                        <Icon name="undo" size={15}/>取消归档
                      </Action>}
                      <Action
                        className="memo-card-edit" label="编辑小记"
                        onClick={() => void select(doc.id)}
                      >
                        <Icon name="edit" size={16} />
                      </Action>
                      <Dropdown className="memo-card-menu" trigger={["click"]} menu={{ items: [
                        { key: "pin", icon: <Icon name="pin" size={16}/>, label: doc.pinned ? "取消置顶" : "置顶" },
                        { key: "archive", icon: <Icon name="archive" size={16}/>, label: archived ? "取消归档" : "归档" },
                        { key: "before-delete", type: "divider" },
                        { key: "delete", icon: <Icon name="trash" size={16}/>, label: "删除", danger: true },
                      ], onClick: ({ key }) => void memoAction(doc, key) }}>
                        <Action className="memo-more" label="小记操作"><Icon name="more" size={16} /></Action>
                      </Dropdown>
                    </div>
                  </header>
                  <MemoBody doc={doc} onTag={tag => setSelectedTags(current => toggleFilterTag(current, tag))} />
                </div>}
              </article>
            ))}
            {data.hasMore && (
              <Action
                className="memo-stream-more"
                onClick={() => void data.more()}
              >
                加载更多
              </Action>
            )}
            {!data.loading && !data.error && !data.items.length && (
              <MemoEmpty
                filtered={filtered}
                dateOnly={scope === "all" && filterCount === 1 ? dayLabel : undefined}
                archivedOnly={archived && !filtered}
                pendingOnly={pendingTasks && !filtered}
                onClear={() => {
                  if (!filtered) setScope("all");
                  resetFilters();
                }}
              />
            )}
          </div>
        </div>
      </section>
      <Modal open={!!deleteId} title="删除这条小记？" okText="删除" cancelText="取消" okButtonProps={{ danger: true }} confirmLoading={busy} onOk={() => void deleteMemo()} onCancel={() => { if (!busy) setDeleteId(null); }}>
        <p>删除后可在回收站恢复。</p>
      </Modal>

    </main>
  );
}

function MemoInlineEditor({ doc, allTags, notify, onUpdated }: { doc: Document; allTags: string[]; notify(s: string): void; onUpdated(): void }) {
  const resolved = useQuery(async () => ({ ...doc, content: { ...doc.content, payload: withAssetUrls(doc.content.payload, await resolveAssets(doc.content.payload)) } }), [doc.id]);
  if (resolved.error) return <p className="inline-error">{resolved.error}</p>;
  if (!resolved.data) return <p className="inline-status">正在加载…</p>;
  return <MemoPaper key={doc.id} editingDocument={resolved.data} draftKey={`yumo-memo-edit-${doc.id}`} allTags={allTags} notify={notify} onPublished={onUpdated} onCancel={onUpdated} />;
}

const previewExtensions = extensions.filter(
  (extension) =>
    !["blockControls", "blockIdentity", "knowledgeTools"].includes(
      extension.name,
    ),
);
function MemoPreview({ content }: { content: ContentNode }) {
  const resolved = useQuery(
    async () => withAssetUrls(content, await resolveAssets(content)),
    [content],
  );
  const editor = useEditor({
    extensions: previewExtensions,
    editable: false,
    content,
    editorProps: {
      attributes: { class: "memo-stream-rich", "aria-label": "小记正文" },
    },
  });
  useEffect(() => {
    if (editor && resolved.data)
      editor.commands.setContent(resolved.data, { emitUpdate: false });
  }, [editor, resolved.data]);
  return (
    <div className="memo-stream-preview">
      <EditorContent editor={editor} />
    </div>
  );
}

function MemoBody({ doc, onTag }: { doc: Document; onTag(tag: string): void }) {
  const preview = useMemo(() => compactMemoPreview(doc.content.payload), [doc.content.payload]);
  const tags = doc.tags.length ? <MemoTags className="memo-stream-tags" tags={doc.tags} onAction={onTag}/> : null;
  const first = preview.content?.[0];
  // Keep formatting, links and non-text blocks under the read-only editor.
  const plainFirst = tags && first?.type === "paragraph" && first.content?.length &&
    first.content.every(node => node.type === "text" && !node.marks?.length) &&
    !first.attrs?.textAlign && !first.attrs?.indent;
  const rest = useMemo(() => ({ ...preview, content: preview.content?.slice(1) }), [preview]);
  if (!plainFirst) return <><MemoPreview content={preview}/>{tags}</>;
  return <>
    <div className="memo-leading-line"><span>{first.content?.map(node => node.text).join("")}</span></div>
    {!!rest.content?.length && <MemoPreview content={rest}/>}
    {tags}
  </>;
}

function MemoEmpty({ filtered, dateOnly, archivedOnly, pendingOnly, onClear }: {
  filtered: boolean;
  dateOnly?: string;
  archivedOnly: boolean;
  pendingOnly: boolean;
  onClear(): void;
}) {
  return (
    <div className="memo-empty">
      <InkIllustration scene={filtered ? "search" : archivedOnly ? "folder" : "memo"}/>
      {dateOnly ? <>
        <strong>{dateOnly}还没有小记</strong>
        <Action className="empty-action memo-view-all" onClick={onClear}>查看全部小记</Action>
      </> : <>
        <strong>{archivedOnly ? "暂无已归档小记" : pendingOnly ? "暂无未完成待办" : filtered ? "没有符合筛选的小记" : "暂无小记"}</strong>
        <small>{archivedOnly ? "归档后的小记会显示在这里。" : pendingOnly ? "含未勾选待办的小记会显示在这里。"
          : filtered ? "试试其他日期、标签或搜索词。" : "记下此刻的想法，让灵感有处安放。"}</small>
        {(filtered || archivedOnly || pendingOnly) && (
          <Action className="empty-action" onClick={onClear}>
            {!filtered && <Icon name="back" size={16}/>}{filtered ? "清除筛选" : "返回全部小记"}
          </Action>
        )}
      </>}
    </div>
  );
}
