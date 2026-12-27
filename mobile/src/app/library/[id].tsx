import { notify } from '../../ui/notices';
import { LibraryMark } from '../../ui/Covers';
import { relativeEditTime } from '../../ui/dateLabels';
import { SortableDirectory } from '../../ui/SortableDirectory';
import { CatalogEmpty } from '../../ui/CatalogEmpty';
import { Text } from '../../ui/Typography';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronRight, ChevronDown, FileText, Folder, Pin, MoreHorizontal, Plus, Search } from 'lucide-react-native';
import { useQuery, useRepository } from '../../storage/hooks';
import { notifyDataChanged } from '../../storage/changes';
import { BarAction, Button, Empty, Field, Page, Sheet, SheetAction, perform, navigateBack } from '../../ui/components';

import { CoverPicker } from '../../ui/Libraries';
import { type IconName } from '../../ui/FigmaIcon';
import { ConfirmDialog, type ConfirmRequest } from '../../ui/ConfirmDialog';
import { type DirectoryEntry } from '../../domain/document';
import { flattenDirectory } from '../../domain/directory';
import { useTheme } from '../../ui/theme';

export default function Library() {
  const { id, editCover } = useLocalSearchParams<{ id: string; editCover?: string }>(),
    repo = useRepository(),
    c = useTheme();
  const [panel, setPanel] = useState<'more' | 'edit' | 'add' | 'group' | 'entry' | 'rename' | 'cover' | null>(null);
  const [selectedEntry, setSelectedEntry] = useState<DirectoryEntry | null>(null),
    [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [name, setName] = useState(''),
    [description, setDescription] = useState(''),
    [cover, setCover] = useState('#c98f5d');
  const [parent, setParent] = useState<string | null>(null),
    [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false),
    lock = useRef(false);
  const query = useQuery(async () => {
    const [libraries, documents, words, directory] = await Promise.all([
      repo.libraries(),
      repo.summaries({ libraryId: id, presentation: 'note' }),
      repo.wordCount({ libraryId: id, presentation: 'note' }),
      repo.directory(id),
    ]);
    const data = { requestedId: id, library: libraries.find((k) => k.id === id), documents, words, directory };
    // A secondary browsing log must not hold up or fail the directory read.
    if (data.library) void repo.recordLibraryView(id).catch((error) => console.warn('知识库浏览记录未更新', error));
    return data;
  }, [id, repo]);
  const data = query.data?.requestedId === id ? query.data : undefined;
  const openCover = useRef(editCover === '1');
  useEffect(() => {
    if (openCover.current && data?.library) {
      openCover.current = false;
      setCover(data.library.cover);
      setPanel('cover');
    }
  }, [data]);
  const run = (action: () => Promise<void>) =>
    perform(async () => {
      if (lock.current) return;
      lock.current = true;
      setBusy(true);
      try {
        await action();
      } finally {
        lock.current = false;
        setBusy(false);
        query.refresh();
      }
    });
  const askDelete = (request: ConfirmRequest) => {
    setPanel(null);
    setConfirm(request);
  };
  const documents = useMemo(() => new Map(data?.documents.map((doc) => [doc.id, doc])), [data?.documents]);
  const rows = useMemo(() => flattenDirectory(data?.directory ?? [], expanded), [data?.directory, expanded]);
  const folderRows = useMemo(() => flattenDirectory(data?.directory ?? [], {}, true), [data?.directory]);
  const selectedDocumentId = selectedEntry?.documentId;
  function entry({ item, depth, open }: (typeof rows)[number]): React.ReactNode {
    const indent = Math.min(depth, 8) * 18;
    const doc = item.documentId ? documents.get(item.documentId) : undefined;
    if (item.documentId && !doc) return null;
    const Icon = doc ? FileText : Folder;
    const Toggle = open ? ChevronDown : ChevronRight;
    const label = doc ? doc.title || '无标题笔记' : item.name;
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: indent, marginRight: -10 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={doc ? {} : { expanded: open }}
          onPress={() =>
            doc ? router.push('/document/' + doc.id) : setExpanded((prev) => ({ ...prev, [item.id]: !open }))
          }
          style={({ pressed }) => ({
            flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, borderRadius: 8,
            backgroundColor: pressed ? c.field : 'transparent',
          })}
        >
          <Icon size={19} strokeWidth={1.7} color={c.muted} />
          <Text numberOfLines={1} style={{ flex: 1, color: c.text, fontSize: 16, fontWeight: doc ? '400' : '500' }}>
            {label}
          </Text>
          {item.pinned && <Pin size={13} color={c.muted} />}
          {!doc ? <Toggle size={16} color={c.muted} /> : depth < 3 && (
            <Text numberOfLines={1} style={{ color: c.muted, fontSize: 12, maxWidth: '32%' }}>
              {relativeEditTime(doc.updatedAt)}
            </Text>
          )}
        </Pressable>
        <BarAction icon={MoreHorizontal} label={doc ? '笔记目录操作' : '节点操作'}
          onPress={() => {
            setSelectedEntry(item);
            setPanel('entry');
          }}
        />
      </View>
    );
  }
  const action = (icon: IconName, title: string, detail: string, onPress: () => void, danger = false) => (
    <SheetAction icon={icon} title={title} detail={detail} disabled={busy} danger={danger} onPress={onPress} />
  );
  return (
    <Page
      scroll={false}
      overlays={
        <>
          <Sheet
            dismissible={!busy}
            visible={panel !== null}
            title={
              panel === 'cover'
                ? '更换封面'
                : panel === 'edit'
                  ? '编辑信息'
                  : panel === 'add'
                    ? '添加到目录'
                    : panel === 'group'
                      ? '新增节点'
                      : panel === 'rename'
                        ? selectedDocumentId
                          ? '重命名笔记'
                          : '重命名节点'
                        : panel === 'entry'
                          ? '目录操作'
                          : '更多'
            }
            subtitle={
              panel === 'add'
                ? '选择要添加的内容类型'
                : panel === 'group'
                  ? '节点用于分组整理，可以继续嵌套'
                  : panel === 'edit'
                    ? '修改知识库名称与简介'
                    : undefined
            }
            onBack={
              panel === 'group'
                ? () => setPanel('add')
                : panel === 'edit'
                  ? () => setPanel('more')
                  : panel === 'rename'
                    ? () => setPanel('entry')
                    : undefined
            }
            onClose={() => {
              if (!busy) setPanel(null);
            }}
          >
            {(dismiss) => (
              <>
                {panel === 'cover' && (
                  <View style={{ gap: 16 }}>
                    <CoverPicker id={id} value={cover} onChange={setCover} />
                    <View style={{ flexDirection: 'row', gap: 12, justifyContent: 'flex-end' }}>
                      <Button disabled={busy} onPress={() => dismiss(() => setPanel(null))}>
                        取消
                      </Button>
                      <Button
                        primary
                        disabled={busy || cover === data?.library?.cover}
                        onPress={() =>
                          run(async () => {
                            await repo.updateLibraryCover(id, cover);
                            notify('封面已更新');
                            notifyDataChanged();
                            dismiss(() => setPanel(null));
                          })
                        }
                      >
                        {busy ? '保存中…' : '确定'}
                      </Button>
                    </View>
                  </View>
                )}
                {panel === 'add' && (
                  <>
                    {action('folder', '节点', '用于分组整理，可以继续嵌套子节点', () => {
                      setName('');
                      setPanel('group');
                    })}
                    {action('file', '笔记', '新建一篇文档并开始编辑', () =>
                      run(async () => {
                        const doc = await repo.create('note', id);
                        if (parent) await repo.moveDocument(doc, id, parent);
                        dismiss(() => {
                          setPanel(null);
                          router.push(`/document/${doc}?edit=1&new=1`);
                        });
                      }),
                    )}
                  </>
                )}
                {panel === 'more' && (
                  <>
                    {action('image', '更换封面', '', () => {
                      setCover(data!.library!.cover);
                      setPanel('cover');
                    })}
                    {action('edit', '名称与简介', '', () => {
                      setName(data?.library?.name ?? '');
                      setDescription(data?.library?.description ?? '');

                      setPanel('edit');
                    })}
                    {data?.library &&
                      action(
                        'trash',
                        '删除知识库',
                        '',
                        () =>
                          dismiss(() =>
                            askDelete({
                              requireCode: true, title: '删除知识库？',
                              message: `将把${data?.library ? `“${data.library.name}”` : '当前知识库'}及其中的笔记和小记移入回收站。`,
                              confirmLabel: '删除知识库',
                              onConfirm: () =>
                                run(async () => {
                                  await repo.trashLibrary(id);
                                  notify('知识库已移入回收站');
                                  notifyDataChanged();
                                  navigateBack();
                                }),
                            }),
                          ),
                        true,
                      )}
                  </>
                )}
                {(panel === 'edit' || panel === 'group' || panel === 'rename') && (
                  <View style={{ gap: 14 }}>
                    <Field
                      placeholder={
                        panel === 'edit'
                          ? '知识库名称'
                          : panel === 'rename' && selectedDocumentId
                            ? '笔记名称'
                            : '节点名称'
                      }
                      value={name}
                      onChangeText={setName}
                    />
                    {panel === 'edit' && (
                      <>
                        <Field placeholder="简介（选填）" value={description} onChangeText={setDescription} multiline />
                      </>
                    )}
                    {panel === 'group' && (
                      <>
                        <Text style={{ color: c.muted, fontSize: 12 }}>放在</Text>
                        {[{ item: { id: '', name: '根目录' }, depth: -1 }, ...folderRows].map(({ item, depth }) => (
                          <Pressable
                            key={item.id}
                            accessibilityRole="radio"
                            accessibilityState={{ checked: parent === (item.id || null) }}
                            onPress={() => setParent(item.id || null)}
                            style={{
                              flexDirection: 'row',
                              alignItems: 'center',
                              minHeight: 48,
                              paddingLeft: Math.max(0, depth + 1) * 14,
                            }}
                          >
                            <Text style={{ flex: 1, color: c.text }}>{item.name}</Text>
                            <Text style={{ color: c.text }}>{parent === (item.id || null) ? '◉' : '○'}</Text>
                          </Pressable>
                        ))}
                      </>
                    )}
                    <Button
                      primary
                      disabled={busy || !name.trim()}
                      onPress={() =>
                        run(async () => {
                          if (panel === 'edit') {
                            if (!data?.library) throw new Error('知识库不存在');
                            await repo.putLibrary(name, description, data.library.cover, id);
                          } else if (panel === 'group') await repo.createGroup(id, name, parent);
                          else if (selectedDocumentId) {
                            const note = await repo.get(selectedDocumentId);
                            if (!note || note.deletedAt || note.knowledgeBaseId !== id)
                              throw new Error('笔记不存在或已移出当前知识库');
                            if (note.title !== name.trim())
                              await repo.save(note.id, note.revision, name.trim(), note.content);
                          } else if (selectedEntry) await repo.renameGroup(selectedEntry.id, name);
                          notify(panel === 'edit' ? '知识库信息已保存' : panel === 'group' ? '节点已创建' : '已重命名');
                          notifyDataChanged();
                          dismiss(() => setPanel(null));
                        })
                      }
                    >
                      {busy ? '保存中…' : panel === 'group' ? '创建节点' : '保存'}
                    </Button>
                  </View>
                )}
                {panel === 'entry' && selectedEntry && (
                  <Button
                    onPress={() =>
                      run(async () => {
                        await repo.setDirectoryEntryPinned(selectedEntry.id, !selectedEntry.pinned);
                        notify(selectedEntry.pinned ? '已取消置顶' : '已置顶');
                        notifyDataChanged();
                        dismiss();
                      })
                    }
                  >
                    {selectedEntry.pinned ? '取消置顶' : '置顶'}
                  </Button>
                )}
                {panel === 'entry' &&
                  selectedEntry &&
                  (selectedDocumentId ? (
                    <>
                      <Button
                        onPress={() => {
                          setName(documents.get(selectedDocumentId)?.title ?? '');
                          setPanel('rename');
                        }}
                      >
                        重命名笔记
                      </Button>
                      <View style={{ height: 1, backgroundColor: c.line }} />
                      {action(
                        'trash',
                        '删除笔记',
                        '删除后可在回收站恢复',
                        () =>
                          dismiss(() =>
                            askDelete({
                              title: '删除笔记？',
                              message: `将把“${documents.get(selectedDocumentId)?.title || '无标题笔记'}”移入回收站。`,
                              confirmLabel: '删除笔记',
                              onConfirm: () =>
                                run(async () => {
                                  await repo.trashDocument(selectedDocumentId);
                                  notify('笔记已移入回收站');
                                  notifyDataChanged();
                                }),
                            }),
                          ),
                        true,
                      )}
                    </>
                  ) : (
                    <>
                      <Button
                        onPress={() => {
                          setName(selectedEntry.name);
                          setPanel('rename');
                        }}
                      >
                        重命名节点
                      </Button>
                      <Button
                        onPress={() => {
                          setParent(selectedEntry.id);
                          setPanel('add');
                        }}
                      >
                        添加子节点或笔记
                      </Button>
                      <View style={{ height: 1, backgroundColor: c.line }} />
                      {action(
                        'trash',
                        '删除节点',
                        '笔记和子节点移到上一级',
                        () =>
                          dismiss(() =>
                            askDelete({
                              title: '删除节点？',
                              message: `将删除节点“${selectedEntry.name}”，其中的笔记和子节点会移到上一级。`,
                              confirmLabel: '删除节点',
                              onConfirm: () =>
                                run(async () => {
                                  await repo.removeGroup(selectedEntry.id);
                                  notify('节点已删除');
                                  notifyDataChanged();
                                }),
                            }),
                          ),
                        true,
                      )}
                    </>
                  ))}
              </>
            )}
          </Sheet>
          {confirm && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}
        </>
      }
      back
      title=""
      action={
        data?.library && (
          <View style={{ flexDirection: 'row' }}>
            <BarAction icon={Search} label="搜索此知识库"
              onPress={() => router.push({ pathname: '/search', params: { library: id } })} />
            <BarAction
              icon={Plus}
              label="添加到目录"
              onPress={() => {
                setParent(null);
                setPanel('add');
              }}
            />
            <BarAction icon={MoreHorizontal} label="更多" onPress={() => setPanel('more')} />
          </View>
        )
      }
    >
      <SortableDirectory
        key={id}
        rows={rows}
        renderRow={entry}
        getLabel={(row) =>
          row.item.documentId ? documents.get(row.item.documentId)?.title || '无标题笔记' : row.item.name
        }
        disabled={busy || panel !== null}
        onDragStart={(row) => {
          if (!row.item.documentId) setExpanded((current) => ({ ...current, [row.item.id]: row.open }));
        }}
        onMove={async (sourceId, targetId, before, inside) => {
          const source = data?.directory.find((item) => item.id === sourceId);
          if (!source || lock.current) return;
          lock.current = true;
          setBusy(true);
          try {
            await repo.moveDirectoryEntry(
              sourceId,
              targetId,
              before,
              data!.directory.filter((item) => item.parentId === source.parentId).map((item) => item.id),
              inside,
            );
          } finally {
            lock.current = false;
            setBusy(false);
            query.refresh();
          }
        }}
        empty={data?.library ? <CatalogEmpty /> : null}
        header={
          <>
            {query.error && (
              <Empty title="读取失败" detail={query.error} action={<Button onPress={query.refresh}>重试</Button>} />
            )}
            {data && !data.library && <Empty title="知识库不存在或已移入回收站" />}
            {data?.library && (
              <>
                <View style={{ paddingTop: 12, paddingBottom: 26, gap: 12 }}>
                  <Pressable accessibilityRole="button" accessibilityLabel="更换知识库封面"
                    onPress={() => { setCover(data.library!.cover); setPanel('cover'); }}
                    style={({ pressed }) => ({ alignSelf: 'flex-start', minHeight: 44, minWidth: 44,
                      justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                    <LibraryMark id={id} value={data.library.cover} size={42} />
                  </Pressable>
                  <Text accessibilityRole="header" style={{ color: c.text, fontSize: 28, lineHeight: 37, fontWeight: '700' }}>
                    {data.library.name}
                  </Text>
                  {!!data.library.description && (
                    <Text style={{ color: c.body, fontSize: 15, lineHeight: 23 }}>{data.library.description}</Text>
                  )}
                  <Text style={{ color: c.muted, fontSize: 13 }}>
                    {data.documents.length} 篇笔记 · {data.words.toLocaleString()} 字
                  </Text>
                </View>
                <Text accessibilityRole="header" style={{ fontSize: 13, color: c.muted, fontWeight: '500', marginBottom: 6 }}>目录</Text>
              </>
            )}
          </>
        }
      />
    </Page>
  );
}
