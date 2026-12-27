import { SwipePage, useMemoSectionSwipe } from '../../ui/TabSwipe';
import { Action } from '../../ui/Mobile';
import { MemoFilter, dayRange, type Filter } from '../../ui/MemoFilter';
import { router, useIsFocused } from 'expo-router';
import { usePullSync } from '../../ui/SyncFeedback';
import { MemoEmpty } from '../../ui/MemoEmpty';
import { Text } from '../../ui/Typography';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Pressable, View, useWindowDimensions } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ConfirmDialog, type ConfirmRequest } from '../../ui/ConfirmDialog';
import { notify } from '../../ui/notices';
import { Glass, useSurfaceTarget } from '../../ui/Glass';
import { RiseIn } from '../../ui/RiseIn';
import { FigmaIcon } from '../../ui/FigmaIcon';
import { useMemoSelectionMode } from '../../ui/memoSelection';
import { X } from 'lucide-react-native';
import { usePagedQuery, useQuery, useRepository } from '../../storage/hooks';
import { Button, Empty, Page, dateLabel, perform, styles } from '../../ui/components';
import { useTheme } from '../../ui/theme';
import { MemoCard } from '../../ui/design';
import { MemoSections } from '../../ui/MemoPager';
import { VirtualContent } from '../../ui/VirtualContent';
import { InlineMemo, MemoComposer } from '../../ui/MemoComposer';
import { MemoMenu, type MenuAnchor } from '../../ui/MemoMenu';
import type { DocumentCursor } from '../../storage/DocumentRepository';
import type { Document } from '../../domain/document';

function dayLabel(timestamp: number) {
  const day = new Date(timestamp),
    now = new Date();
  if (day.toDateString() === now.toDateString()) return '今天';
  now.setDate(now.getDate() - 1);
  return day.toDateString() === now.toDateString()
    ? '昨天'
    : day.getFullYear() === new Date().getFullYear()
      ? dateLabel(timestamp)
      : day.toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' });
}

function useMemoList(mode: number, oldest: boolean, tags: string[], day?: number) {
  const repo = useRepository();
  const options = {
    presentation: 'memo' as const,
    order: oldest ? ('oldest' as const) : ('recent' as const),
    tags,
    pinnedFirst: true,
    archived: mode === 2,
    pendingTasks: mode === 1,
    memoRange: day !== undefined ? dayRange(day) : undefined,
  };
  const key = JSON.stringify(options);
  const pages = usePagedQuery<Document, DocumentCursor>((cursor) => repo.page(options, cursor), [repo, key], true);
  const meta = useQuery(async () => ({ key, visible: await repo.count(options) }), [repo, key], true);
  return { options, key, pages, meta, tags, day, visible: pages.data ?? [],
    filteredTotal: meta.data?.key === key ? meta.data.visible : 0 };
}

export default function Memos() {
  const repo = useRepository(),
    c = useTheme();
  const [tags, setTags] = useState<string[]>([]),
    [filter, setFilter] = useState(false),
    [menu, setMenu] = useState<{ document: Document; anchor: MenuAnchor } | null>(null);
  const focused = useIsFocused();
  // Stagger WebView creation so the first page transition need not mount both editors.
  const [warm, setWarm] = useState(focused ? 1 : 0);
  useEffect(() => {
    if (warm >= 2) return;
    const handle = requestIdleCallback(() => setWarm(warm + 1));
    return () => cancelIdleCallback(handle);
  }, [warm]);
  const [editingMemo, setEditingMemo] = useState<Document>();
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [selected, setSelected] = useState<string[]>([]),
    [busy, setBusy] = useState(false);
  const selecting = useMemoSelectionMode((s) => s.selecting);
  const setSelecting = useMemoSelectionMode((s) => s.setSelecting);
  const insets = useSafeAreaInsets(),
    { width } = useWindowDimensions(),
    barWidth = Math.min(336, width - 32);
  const surface = useSurfaceTarget((s) => selecting ? s.target : undefined);
  const running = useRef(false);
  const selectionVersion = useRef(0);
  const cancelSelection = useCallback(() => {
    if (!running.current) {
      setSelected((ids) => ids.length ? [] : ids);
      setSelecting(false);
    }
  }, [setSelecting]);
  useFocusEffect(
    useCallback(
      () => () => {
        selectionVersion.current++;
        setSelected((ids) => ids.length ? [] : ids);
        setSelecting(false);
      },
      [setSelecting],
    ),
  );
  useEffect(() => {
    if (!selecting) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      cancelSelection();
      return true;
    });
    return () => subscription.remove();
  }, [selecting, cancelSelection]);
  const [mode, change] = useState(0),
    [day, setDay] = useState<number>(),
    [oldest, sort] = useState(false);
  const changeSection = useCallback((index: number) => {
    change(index);
    setDay(undefined);
    setTags((previous) => previous.length ? [] : previous);
  }, []);
  const position = useMemoSectionSwipe(mode, changeSection);
  const sections = [
    useMemoList(0, oldest, mode === 0 ? tags : [], mode === 0 ? day : undefined),
    useMemoList(1, oldest, mode === 1 ? tags : [], mode === 1 ? day : undefined),
    useMemoList(2, oldest, mode === 2 ? tags : [], mode === 2 ? day : undefined),
  ];
  const { options, key, pages, meta, visible, filteredTotal } = sections[mode];
  useEffect(() => {
    selectionVersion.current++;
    setSelected((ids) => ids.length ? [] : ids);
    setSelecting(false);
  }, [key, setSelecting]);
  const apply = (v: Filter) => {
    setTags(v.tags);
    sort(v.oldest);
    setDay(v.day);
    setFilter(false);
  };
  const refresh = useCallback(() => {
    pages.refresh();
    meta.refresh();
  }, [pages.refresh, meta.refresh]);
  const refreshControl = usePullSync(refresh, !selecting && !busy);
  const toggleTag = (tag: string) => {
    if (running.current) return;
    setTags((current) => (current.includes(tag) ? current.filter((t) => t !== tag) : [...current, tag]));
    setSelected((ids) => ids.length ? [] : ids);
  };
  const toggle = useCallback((id: string) => {
    if (running.current) return;
    setSelecting(true);
    setSelected((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }, [setSelecting]);
  const showMenu = useCallback((document: Document, anchor: MenuAnchor) => setMenu({ document, anchor }), []);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const allSelected = filteredTotal > 0 && selected.length === filteredTotal;
  const selectAll = () =>
    perform(async () => {
      if (running.current) return;
      if (allSelected) {
        setSelected((ids) => ids.length ? [] : ids);
        return;
      }
      running.current = true;
      setBusy(true);
      try {
        const version = selectionVersion.current;
        const ids = await repo.ids(options);
        if (version !== selectionVersion.current) return;
        setSelected(ids);
        setSelecting(ids.length > 0);
      } finally {
        running.current = false;
        setBusy(false);
      }
    });
  const deleteMemos = (ids: string[]) => {
    if (running.current || !ids.length) return;
    perform(async () => {
      running.current = true;
      setBusy(true);
      const deleted: string[] = [];
      try {
        for (const id of ids) {
          await repo.trashDocument(id);
          deleted.push(id);
        }
        setSelected((ids) => ids.length ? [] : ids);
        setSelecting(false);
      } finally {
        // Even if a later item fails, allow undo for the items already deleted.
        if (deleted.length) {
          setSelected((current) => current.filter((id) => !deleted.includes(id)));
          const remaining = [...deleted];
          notify(deleted.length > 1 ? `已删除 ${deleted.length} 条小记` : '已删除小记', async () => {
            if (running.current) throw new Error('请等待当前操作完成');
            running.current = true;
            setBusy(true);
            try {
              while (remaining.length) {
                await repo.restoreDocument(remaining[0]);
                remaining.shift();
              }
            } finally {
              running.current = false;
              setBusy(false);
              refresh();
            }
          });
        }
        running.current = false;
        setBusy(false);
        refresh();
      }
    });
  };
  const applySelection = (kind: 'pin' | 'delete') => {
    if (running.current || !selected.length) return;
    const ids = [...selected];
    if (kind === 'delete') {
      deleteMemos(ids);
      return;
    }
    perform(async () => {
      running.current = true;
      setBusy(true);
      try {
        for (const id of ids) await repo.metadata(id, { pinned: true });
        notify(`已置顶 ${ids.length} 条小记`);
        setSelected((ids) => ids.length ? [] : ids);
        setSelecting(false);
      } finally {
        running.current = false;
        setBusy(false);
        refresh();
      }
    });
  };
  const confirmDelete = () => {
    if (!selected.length || running.current) return;
    setConfirm({
      title: `删除这 ${selected.length} 条小记？`,
      message: '删除后可在回收站恢复。',
      onConfirm: () => applySelection('delete'),
    });
  };
  const buildRows = useCallback((visible: Document[] = []) => {
    // Each date label is a virtual cell; the shared overlay handles sticky push-off.
    const memoRows: ReactNode[] = [],
      stickyHeaderIndices: number[] = [];
    const groups = new Map<string, Document[]>();
    for (const doc of visible) {
      const label = doc.pinned ? '置顶' : dayLabel(doc.updatedAt);
      const group = groups.get(label) ?? [];
      group.push(doc);
      groups.set(label, group);
    }
    for (const [label, docs] of groups) {
      if (memoRows.length) memoRows.push(<View key={`space-${label}`} style={{ height: 26 }} />);
      stickyHeaderIndices.push(1 + memoRows.length);
      memoRows.push(
        <View
          key={`day-${label}`}
          style={{
            marginHorizontal: -22,
            paddingHorizontal: 22,
            paddingVertical: 8,
            marginBottom: 10,
            backgroundColor: c.background,
          }}
        >
          <Text
            accessibilityRole="header"
            style={{ color: c.mix('#7d8077', '#888888'), fontSize: 12, fontWeight: '600' }}
          >
            {label}
          </Text>
        </View>,
      );
      for (const doc of docs)
        memoRows.push(
          <View key={doc.id} style={{ marginBottom: 10 }}>
            <MemoCard
              document={doc}
              selecting={selecting}
              selected={selectedIds.has(doc.id)}
              onSelect={toggle}
              onMore={showMenu}
            />
          </View>,
        );
    }
    return { memoRows, stickyHeaderIndices, labels: [...groups.keys()] };
  }, [c, selecting, selectedIds, toggle, showMenu]);
  const [all, pending, archived] = sections.map(({ pages }) => pages.data);
  const rows = [
    useMemo(() => buildRows(all), [buildRows, all]),
    useMemo(() => buildRows(pending), [buildRows, pending]),
    useMemo(() => buildRows(archived), [buildRows, archived]),
  ];
  function renderSection(section: ReturnType<typeof useMemoList>, mode: number, active: boolean) {
    const { key, pages, visible, filteredTotal, tags, day } = section;
    const { data, error } = pages;
    const { memoRows, stickyHeaderIndices, labels } = rows[mode];
    return (
      <SwipePage key={mode} section index={mode} active={active}>
        <VirtualContent
          refreshControl={refreshControl}
          onEndReached={active ? pages.loadMore : undefined}
          resetKey={key}
          preserveInstance
          contentStyle={[styles.content, { gap: 0, paddingBottom: insets.bottom + (selecting || mode === 2 ? 100 : 190) }]}
          stickyHeaderIndices={stickyHeaderIndices}
          labels={labels}
        >
          <View>
            {!selecting && (
              <>
                {mode !== 0 && filteredTotal > 0 && !tags.length && (
                  <Text style={{ marginTop: 12, color: c.muted, fontSize: 13 }}>{filteredTotal} 条</Text>
                )}
                <View style={{ height: 14 }} />
                {day !== undefined && (
                  <Button subtle onPress={() => setDay(undefined)}>
                    {dateLabel(day)} ×
                  </Button>
                )}
              </>
            )}
            {tags.length > 0 ? (
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 6,
                  marginTop: 0,
                  marginBottom: 18,
                }}
              >
                {tags.map((tag) => (
                  <Pressable
                    key={tag}
                    accessibilityLabel={`移除标签筛选 ${tag}`}
                    onPress={() => toggleTag(tag)}
                    style={{
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 4,
                      height: 26,
                      paddingLeft: 10,
                      paddingRight: 8,
                      borderRadius: 9,
                      backgroundColor: c.mix('#e8e8e9', '#434343'),
                    }}
                  >
                    <Text style={{ color: c.mix('#45484d', '#acacac'), fontSize: 11 }}>#{tag}</Text>
                    <X size={12} color={c.mix('#45484d', '#acacac')} />
                  </Pressable>
                ))}
                <Text style={{ color: c.muted, fontSize: 11, marginLeft: 4 }}>{filteredTotal} 条</Text>
              </View>
            ) : null}

            {error && <Empty title="读取失败" detail={error} action={<Button onPress={refresh}>重试</Button>} />}
          </View>
          {memoRows}
          {data && !visible.length && !error && (
            <MemoEmpty
              filtered={!!tags.length || day !== undefined}
              mode={mode}
              onReset={() => {
                apply({ tags: [], oldest });
              }}
            />
          )}

          {pages.hasMore && (
            <Button subtle disabled={pages.loading} onPress={pages.loadMore}>
              {pages.loading ? '加载中…' : '加载更多'}
            </Button>
          )}
          {!!visible.length && !pages.hasMore && (
            <Text style={{ fontSize: 10, color: c.mix('#b6b7af', '#858585'), textAlign: 'center', marginTop: 28 }}>
              已经到底了
            </Text>
          )}
        </VirtualContent>
      </SwipePage>
    );
  }

  return (
    <Page
      scroll={false}
      title="小记"
      header={
        selecting ? (
          <View
            style={{
              height: 48,
              marginTop: 20,
              marginBottom: 18,
              paddingHorizontal: 22,
              flexDirection: 'row',
              alignItems: 'center',
            }}
          >
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={cancelSelection}
              style={{ width: 64, minHeight: 44, justifyContent: 'center', opacity: busy ? 0.35 : 1 }}
            >
              <Text style={{ color: c.text, fontSize: 14 }}>取消</Text>
            </Pressable>
            <Text style={{ flex: 1, textAlign: 'center', color: c.text, fontSize: 16, fontWeight: '600' }}>
              已选择 {selected.length} 项
            </Text>
            <Pressable
              accessibilityRole="button"
              disabled={busy || !visible.length}
              onPress={selectAll}
              style={{
                width: 64,
                minHeight: 44,
                alignItems: 'flex-end',
                justifyContent: 'center',
                opacity: busy ? 0.35 : 1,
              }}
            >
              <Text style={{ color: c.text, fontSize: 14 }}>{allSelected ? '全不选' : '全选'}</Text>
            </Pressable>
          </View>
        ) : undefined
      }
      action={
        <View style={{ flexDirection: 'row', gap: 8, marginRight: -10 }}>
          <Action name="magnifying-glass" label="搜索小记" onPress={() => router.push('/search?scope=memo')} />
          <Action name="funnel-simple" label="小记筛选" onPress={() => setFilter(true)} />
          {filteredTotal > 0 && <Action name="dots-three" label="多选小记" onPress={selectAll} />}
        </View>
      }
      footer={
        <>
          {selecting ? (
            <RiseIn
              style={{
                position: 'absolute',
                bottom: Math.max(12, insets.bottom + 4),
                left: (width - barWidth) / 2,
                width: barWidth,
                height: 62,
                flexDirection: 'row',
                alignItems: 'center',
                borderRadius: 22,
                paddingHorizontal: 6,
                borderWidth: 1,
                borderColor: c.mix('#0000000d', '#ffffff11'),
                boxShadow: c.dark ? '0px 10px 28px #00000043' : '0px 10px 28px #1e1e1c1f',
              }}
            >
              <Glass
                root={false}
                target={surface}
                radius={20}
                saturation={1.4}
                color={c.nav}
                style={{ borderRadius: 22 }}
              />
              {(['pin', 'archive', 'delete'] as const).map((kind) => {
                const color = kind === 'delete' ? c.mix('#c0452f', '#ef7a62') : c.text;
                return (
                  <Pressable
                    key={kind}
                    accessibilityRole="button"
                    disabled={!selected.length || busy}
                    onPress={() =>
                      kind === 'pin'
                        ? applySelection('pin')
                        : kind === 'archive'
                          ? perform(async () => {
                              setBusy(true);
                              running.current = true;
                              try {
                                await repo.archiveMemos(selected, mode !== 2);
                                notify(`${mode === 2 ? '已取消归档' : '已归档'} ${selected.length} 条小记`);
                                setSelected((ids) => ids.length ? [] : ids);
                                setSelecting(false);
                                refresh();
                              } finally {
                                running.current = false;
                                setBusy(false);
                              }
                            })
                          : confirmDelete()
                    }
                    style={{
                      flex: 1,
                      height: 54,
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                      opacity: !selected.length || busy ? 0.35 : 1,
                    }}
                  >
                    <FigmaIcon
                      name={kind === 'pin' ? 'pin' : kind === 'archive' ? 'folder' : 'trash'}
                      size={19}
                      color={color}
                    />
                    <Text style={{ color, fontSize: 11 }}>
                      {kind === 'pin'
                        ? '置顶'
                        : kind === 'archive'
                          ? mode === 2
                            ? '取消归档'
                            : '归档'
                          : `删除${selected.length ? `（${selected.length}）` : ''}`}
                    </Text>
                  </Pressable>
                );
              })}
            </RiseIn>
          ) : null}
          {[0, 1].map((section) => (section < warm || (focused && mode === section)) && (
            <InlineMemo key={section} task={section === 1} focused={focused}
              shown={mode === section && !selecting && !editingMemo} onSaved={refresh} />
          ))}
        </>
      }
      overlays={
        <>
          <MemoComposer
            visible={!!editingMemo}
            document={editingMemo}
            onClose={() => setEditingMemo(undefined)}
            onSaved={refresh}
          />
          {filter && (
            <MemoFilter mode={mode} value={{ tags, day, oldest }} onApply={apply} onClose={() => setFilter(false)} />
          )}
          {menu && (
            <MemoMenu
              anchor={menu.anchor}
              pinned={menu.document.pinned}
              onClose={() => setMenu(null)}
              onPin={() =>
                perform(async () => {
                  await repo.metadata(menu.document.id, { pinned: !menu.document.pinned });
                  notify(menu.document.pinned ? '已取消置顶' : '小记已置顶');
                  refresh();
                })
              }
              archived={mode === 2}
              onArchive={() =>
                perform(async () => {
                  await repo.archiveMemos([menu.document.id], mode !== 2);
                  notify(mode === 2 ? '已取消归档' : '小记已归档');
                  refresh();
                })
              }
              onEdit={() => {
                setEditingMemo(menu.document);
              }}
              onDelete={() =>
                setConfirm({
                  title: '删除这条小记？',
                  message: '删除后可在回收站恢复。',
                  onConfirm: () => deleteMemos([menu.document.id]),
                })
              }
            />
          )}
          {confirm && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}
        </>
      }
    >
      {!selecting && (
        <View style={[styles.content, { paddingBottom: 0 }]}>
          <MemoSections index={mode} position={position} onChange={changeSection} />
        </View>
      )}
      <View style={{ flex: 1, overflow: 'hidden' }}>
        {sections.map((section, i) => renderSection(section, i, i === mode))}
      </View>
    </Page>
  );
}
