import { notify } from '../ui/notices';
import { LibrarySwipeItem } from '../ui/LibrarySwipeItem';
import { ConfirmDialog, type ConfirmRequest } from '../ui/ConfirmDialog';
import { notifyDataChanged } from '../storage/changes';
import { Text } from '../ui/Typography';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Plus } from 'lucide-react-native';
import { useQuery, useRepository } from '../storage/hooks';
import { BarAction, Button, Empty, Page, perform } from '../ui/components';
import { LibraryItem, type LibrarySort, LibraryComposer, sortLibraries, useLibraryDisplay } from '../ui/Libraries';
import { useTheme } from '../ui/theme';
export default function AllLibraries() {
  const repo = useRepository(), c = useTheme();
  const { sort } = useLibraryDisplay();
  const [sorting, setSorting] = useState(false);
  function chooseSort(next: LibrarySort) {
    if (sorting || next === sort) return;
    setOpened(null);
    setSorting(true);
    perform(async () => {
      try {
        await repo.setPreference('libraryDisplay', { sort: next });
        useLibraryDisplay.setState({ sort: next });
      } finally { setSorting(false); }
    });
  }
  const query = useQuery(() => repo.libraries(), [repo]);
  const [create, setCreate] = useState(false);
  const [opened, setOpened] = useState<string | null>(null), [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const pin = (id: string, value: boolean) => perform(async () => { await repo.setLibraryPinned(id, value); notify(value ? '知识库已置顶' : '已取消置顶'); setOpened(null); notifyDataChanged(); query.refresh(); });
  const libraries = sortLibraries(query.data ?? [], sort);
  return (
    <Page virtualized listKey={sort} back title="全部知识库" contentStyle={{ gap: 0 }}
      action={<BarAction label="新建知识库" icon={Plus} onPress={() => setCreate(true)} />}
      overlays={<>
        <LibraryComposer visible={create} onClose={() => setCreate(false)} />
        {confirm && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}
      </>}>
      {query.error && <Empty title="读取失败" detail={query.error} action={<Button onPress={query.refresh}>重试</Button>} />}
      {!!libraries.length && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginVertical: 6 }}>
          {([['updated', '最近更新'], ['created', '最近创建'], ['name', '名称']] as const).map(([key, label]) => (
            <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: sort === key }}
              disabled={sorting} onPress={() => chooseSort(key)} style={{ minHeight: 44, justifyContent: 'center' }}>
              <Text style={{ fontSize: 14, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8,
                overflow: 'hidden', backgroundColor: key === sort ? c.field : 'transparent',
                fontWeight: key === sort ? '600' : '400', color: key === sort ? c.text : c.muted }}>{label}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!!libraries.length && (
        <Text style={{ color: c.muted, fontSize: 12, marginVertical: 8 }}>
          {libraries.length} 个知识库 · 共 {libraries.reduce((count, library) => count + library.count, 0)} 篇笔记
        </Text>
      )}
      {libraries.map(library => (
        <LibrarySwipeItem key={library.id} id={library.id} pinned={!!library.pinned}
          opened={opened === library.id} onOpen={setOpened} onPin={() => pin(library.id, !library.pinned)}
          onDelete={() => setConfirm({
            requireCode: true, title: '删除知识库？', message: `将删除“${library.name}”及其中的所有笔记和小记，并移入回收站。确认删除吗？`,
            confirmLabel: '删除知识库', onConfirm: () => perform(async () => {
              await repo.trashLibrary(library.id);
              notify('知识库已移入回收站');
              setOpened(null);
              notifyDataChanged();
              query.refresh();
            }),
          })}>
          <LibraryItem library={library} />
        </LibrarySwipeItem>
      ))}
      {query.data && !libraries.length && <Empty scene="folder" title="还没有知识库"
        action={<Button onPress={() => setCreate(true)}>新建知识库</Button>} />}
    </Page>
  );
}
