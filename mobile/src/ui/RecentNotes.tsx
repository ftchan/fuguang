import { LibraryMark } from './Covers';
import { router } from 'expo-router';
import { useState } from 'react';
import { View, Pressable } from 'react-native';
import { usePagedQuery, useQuery, useRepository } from '../storage/hooks';
import type { DocumentCursor, NoteActivityItem } from '../storage/DocumentRepository';
import { Action, Sections, SymbolIcon } from './Mobile';
import { Empty, Button, Sheet, relativeEditTime } from './components';
import { Text } from './Typography';
import { useTheme } from './theme';

const tabs = [
  { key: 'edited', label: '最近编辑', scene: 'file', title: '暂无笔记', detail: '新建一篇笔记，在这里继续编辑。' },
  { key: 'viewed', label: '最近浏览', scene: 'clock', title: '暂无浏览记录', detail: '打开过的笔记会显示在这里。' },
  {
    key: 'pinned',
    label: '已置顶',
    scene: 'file',
    title: '暂无置顶笔记',
    detail: '在知识库目录中打开笔记操作，选择「置顶」。',
  },
] as const;
export function RecentNotes() {
  const c = useTheme(),
    repo = useRepository();
  const [index, setIndex] = useState(0),
    [library, setLibrary] = useState<string>(),
    [filter, setFilter] = useState(false);
  const [selected, setSelected] = useState<NoteActivityItem>();
  const libraries = useQuery(() => repo.libraries(), [repo]);
  const tab = tabs[index];
  const notes = usePagedQuery<NoteActivityItem, DocumentCursor>(
    (cursor) => repo.noteActivityPage(tab.key, library, cursor, 40),
    [repo, index, library],
  );
  return (
    <View style={{ gap: 8 }}>
      <Sections
        labels={tabs.map((t) => t.label)}
        index={index}
        onChange={setIndex}
        action={<Action name="funnel-simple" label="按知识库筛选" onPress={() => setFilter(true)} />}
      />
      {library && (
        <Button subtle onPress={() => setLibrary(undefined)}>
          {libraries.data?.find((k) => k.id === library)?.name} ×
        </Button>
      )}
      {notes.error ? (
        <Button onPress={notes.refresh}>读取失败，重试</Button>
      ) : (
        !notes.loading &&
        !notes.data?.length && (
          <Empty
            scene={tab.scene}
            title={(library ? '此知识库' : '') + tab.title}
            detail={tab.detail}
            action={library ? <Button onPress={() => setLibrary(undefined)}>清除筛选</Button> : undefined}
          />
        )
      )}
      <View>
        {notes.data?.map((note) => (
          <View key={note.id} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 62, marginRight: -10 }}>
            <Pressable
              onPress={() => router.push('/document/' + note.id)}
              style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 9 }}
            >
              <SymbolIcon name="file-text" size={20} color={c.muted} />
              <View style={{ flex: 1, gap: 3 }}>
                <Text numberOfLines={1} style={{ fontSize: 16, lineHeight: 23, color: c.text }}>
                  {note.title || '无标题笔记'}
                </Text>
                <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 18, color: c.muted }}>
                  {libraries.data?.find((k) => k.id === note.libraryId)?.name} · {relativeEditTime(note.time)}
                </Text>
              </View>
            </Pressable>
            <Action name="dots-three" label="笔记操作" onPress={() => setSelected(note)} />
          </View>
        ))}
      </View>
      {notes.hasMore && (
        <Button disabled={notes.loading} onPress={notes.loadMore}>
          加载更多
        </Button>
      )}
      <Sheet visible={filter} title="选择知识库" onClose={() => setFilter(false)}>
        <Button
          onPress={() => {
            setLibrary(undefined);
            setFilter(false);
          }}
        >
          全部文档
        </Button>
        {libraries.data?.map((k) => (
          <Button
            key={k.id}
            leading={<LibraryMark id={k.id} value={k.cover} size={22} />}
            onPress={() => {
              setLibrary(k.id);
              setFilter(false);
            }}
          >
            {k.name}
          </Button>
        ))}
      </Sheet>
      {selected && (
        <Sheet visible title={selected.title || '无标题笔记'} onClose={() => setSelected(undefined)}>
          {(dismiss) => (
            <>
              <Button
                onPress={() =>
                  dismiss(() => {
                    setSelected(undefined);
                    router.push('/document/' + selected.id + '?edit=1');
                  })
                }
              >
                编辑笔记
              </Button>
              <Button
                onPress={() =>
                  dismiss(() => {
                    setSelected(undefined);
                    router.push('/library/' + selected.libraryId);
                  })
                }
              >
                进入知识库
              </Button>
            </>
          )}
        </Sheet>
      )}
    </View>
  );
}
