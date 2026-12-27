import { notify } from './notices';
import { CoverGallery, LibraryMark } from './Covers';
import { defaultCover, resolveLibraryMark } from '../domain/libraryMark';
import { Sections } from './Mobile';
import { ScrollView } from 'react-native-gesture-handler';
import { libraryCover, parseLibraryCover } from '../domain/libraryCover';
import { coverEmojis, NotoEmoji } from './NotoEmoji';
import { Text } from './Typography';
import { useEffect, useRef, useState, type ElementRef } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { create } from 'zustand';
import { ChevronRight, Pin } from 'lucide-react-native';
import { useRepository } from '../storage/hooks';
import type { KnowledgeBase } from '../domain/document';
import { FigmaIcon } from './FigmaIcon';

import { Button, Field, Sheet, relativeEditTime, perform } from './components';
import { useTheme } from './theme';

export type LibrarySort = 'updated' | 'name' | 'created';
export const useLibraryDisplay = create<{ sort: LibrarySort }>(() => ({ sort: 'updated' }));
export { sortLibraries } from '../domain/libraryOrder';

export function LibraryItem({ library }: { library: KnowledgeBase }) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`打开知识库：${library.name}${library.pinned ? '，已置顶' : ''}`}
      onPress={() => router.push(`/library/${library.id}`)}
      style={({ pressed }) => ({
        minHeight: 62, paddingVertical: 8, flexDirection: 'row', alignItems: 'center',
        gap: 14, borderRadius: 10, backgroundColor: pressed ? c.field : 'transparent',
      })}
    >
      <LibraryMark id={library.id} value={library.cover} size={28} />
      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
          <Text numberOfLines={1} style={{ flexShrink: 1, fontWeight: '500', fontSize: 16, color: c.text }}>
            {library.name}
          </Text>
          {!!library.pinned && <Pin size={13} color={c.muted} />}
        </View>
        <Text numberOfLines={1} style={{ fontSize: 12, color: c.muted }}>
          {library.count} 篇笔记{library.updatedAt ? ` · ${relativeEditTime(library.updatedAt)}更新` : ''}
        </Text>
      </View>
      <ChevronRight size={16} color={c.muted} />
    </Pressable>
  );
}

export function LibraryComposer({ visible, onClose }: { visible: boolean; onClose(): void }) {
  const repo = useRepository(),
    c = useTheme(),
    lock = useRef(false);
  const [cover, setCover] = useState(defaultCover),
    [name, setName] = useState(''),
    [description, setDescription] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) {
      setCover(defaultCover);
      setName('');
      setDescription('');
      setBusy(false);
      lock.current = false;
    }
  }, [visible]);
  return (
    <Sheet
      visible={visible}
      dismissible={!busy}
      title="新建知识库"
      nativeKeyboardResize
      onClose={() => {
        if (!lock.current) onClose();
      }}
    >
      {(dismiss) => (
        <View style={{ gap: 14 }}>
          <View style={{ gap: 7 }}>
            <Text style={{ color: c.mix('#6f736b', '#929292'), fontSize: 12, fontWeight: '600' }}>名称</Text>
            <Field maxLength={20} placeholder="例如：读书笔记" value={name} onChangeText={setName} />
          </View>
          <View style={{ gap: 7 }}>
            <Text style={{ color: c.mix('#6f736b', '#929292'), fontSize: 12, fontWeight: '600' }}>简介</Text>
            <Field
              maxLength={40}
              placeholder="这个知识库用来记录什么？（选填）"
              value={description}
              onChangeText={setDescription}
            />
          </View>
          <View style={{ gap: 8 }}>
            <Text style={{ color: c.muted, fontSize: 12, fontWeight: '600' }}>知识库图标</Text>
            <CoverGallery icons value={cover} onChange={setCover} />
          </View>
          <Button
            primary
            disabled={busy || !name.trim()}
            onPress={() =>
              perform(async () => {
                if (lock.current) return;
                lock.current = true;
                setBusy(true);
                try {
                  const id = await repo.putLibrary(name.trim(), description.trim(), cover);
                  dismiss(() => {
                    lock.current = false;
                    onClose();
                    notify('知识库已创建');
                    router.push(`/library/${id}`);
                  });
                } catch (e) {
                  lock.current = false;
                  setBusy(false);
                  throw e;
                }
              })
            }
          >
            {busy ? '创建中…' : '创建知识库'}
          </Button>
        </View>
      )}
    </Sheet>
  );
}
export function CoverPicker({
  value,
  id = '',
  onChange,
}: {
  value: string;
  id?: string;
  onChange(value: string): void;
}) {
  const cover = parseLibraryCover(value),
    mark = resolveLibraryMark(id, value);
  const [index, setIndex] = useState(mark.kind === 'emoji' ? 2 : mark.kind === 'icon' ? 0 : 1);
  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: 'center', paddingVertical: 4 }}>
        <LibraryMark id={id} value={value} size={46} />
      </View>
      <Sections labels={['图标', '封面', 'Emoji']} index={index} onChange={setIndex} />
      {index === 2 ? (
        <EmojiPicker
          value={cover.emoji}
          onChange={(emoji) => {
            if (emoji) onChange(libraryCover(cover.color, emoji));
          }}
        />
      ) : (
        <CoverGallery id={id} value={value} icons={index === 0} onChange={onChange} />
      )}
    </View>
  );
}
export function EmojiPicker({
  value,
  onChange,
  clearLabel,
}: {
  value?: string;
  onChange(value?: string): void;
  clearLabel?: string;
}) {
  const c = useTheme();
  const [width, setWidth] = useState(0),
    [page, setPage] = useState(0);
  const pager = useRef<ElementRef<typeof ScrollView>>(null);
  const showClear = !!clearLabel;
  const columns = showClear ? 6 : Math.max(1, Math.min(8, Math.floor((width + 8) / 52)));
  const cellWidth = showClear ? Math.max(0, Math.min(44, (width - 8 * (columns - 1)) / columns)) : 44;
  const perPage = columns * 4 - Number(showClear),
    pages = Math.ceil(coverEmojis.length / perPage);
  const current = Math.min(page, pages - 1);
  useEffect(() => {
    if (width) pager.current?.scrollTo({ x: current * width, animated: false });
  }, [width, perPage]);
  return (
    <View style={{ gap: 14 }}>
      <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} style={{ height: 200, overflow: 'hidden' }}>
        {width > 0 && (
          <ScrollView
            ref={pager}
            horizontal
            pagingEnabled
            nestedScrollEnabled
            directionalLockEnabled
            keyboardShouldPersistTaps="handled"
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={64}
            onScroll={(event) =>
              setPage(Math.max(0, Math.min(pages - 1, Math.round(event.nativeEvent.contentOffset.x / width))))
            }
          >
            {Array.from({ length: pages }, (_, index) => (
              <View key={index} accessibilityRole="radiogroup" style={{ width, height: 200, gap: 8 }}>
                {Math.abs(index - current) <= 1 &&
                  Array.from({ length: 4 }, (_, row) => (
                    <View key={row} style={{ flexDirection: 'row', justifyContent: 'flex-start', gap: 8, height: 44 }}>
                      {coverEmojis
                        .slice(
                          index * perPage + row * columns,
                          Math.min((index + 1) * perPage, index * perPage + (row + 1) * columns),
                        )
                        .map((item) => (
                          <Pressable
                            key={item.id}
                            accessibilityRole="radio"
                            accessibilityLabel={item.name}
                            accessibilityState={{ checked: value === item.id }}
                            onPress={() => onChange(value === item.id ? undefined : item.id)}
                            style={{
                              width: cellWidth,
                              height: 44,
                              alignItems: 'center',
                              justifyContent: 'center',
                              borderRadius: 10,
                              borderWidth: value === item.id ? 1.5 : 0,
                              borderColor: c.text,
                            }}
                          >
                            <NotoEmoji id={item.id} size={30} />
                          </Pressable>
                        ))}
                      {showClear && row === 3 && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={clearLabel}
                          onPress={() => onChange(undefined)}
                          style={{
                            position: 'absolute',
                            left: (columns - 1) * (cellWidth + 8),
                            width: cellWidth,
                            height: 44,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderRadius: 10,
                            borderWidth: 1,
                            borderColor: c.line,
                          }}
                        >
                          <FigmaIcon name="close" size={20} color={c.icon} />
                        </Pressable>
                      )}
                    </View>
                  ))}
              </View>
            ))}
          </ScrollView>
        )}
      </View>
      {width > 0 && (
        <Text accessibilityLiveRegion="polite" style={{ color: c.muted, fontSize: 11, textAlign: 'center' }}>
          {current + 1} / {pages}
        </Text>
      )}
    </View>
  );
}
