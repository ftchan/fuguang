import { notify } from '../ui/notices';
import { SettingsChoice } from '../ui/Settings';
import { searchHit } from '@yumo/core/domain/knowledge.ts';
import { Text, TextInput } from '../ui/Typography';
import { useCallback, useEffect, useRef, useState, type ElementRef } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Clock3, Search as SearchIcon, X, ListFilter } from 'lucide-react-native';
import { usePagedQuery, useQuery, useRepository } from '../storage/hooks';
import { Button, Empty, Page, Sheet, perform } from '../ui/components';
import { LibraryMark } from '../ui/Covers';
import { RecentBrowsing } from '../ui/RecentBrowsing';
import { ResultRow } from '../ui/design';
import { FigmaIcon } from '../ui/FigmaIcon';
import { MemoComposer } from '../ui/MemoComposer';
import type { DocumentCursor } from '../storage/DocumentRepository';
import { normalizeSearch, type Document } from '../domain/document';
import { useTheme } from '../ui/theme';

export default function Search() {
  const repo = useRepository(),
    c = useTheme();
  const input = useRef<ElementRef<typeof TextInput>>(null);
  useFocusEffect(useCallback(() => () => input.current?.blur(), []));
  const [memo, setMemo] = useState<{ document: Document; block: string }>();
  const [query, setQuery] = useState(''),
    [debounced, setDebounced] = useState('');
  const { scope, library } = useLocalSearchParams<{ scope?: string; library?: string }>();
  const [presentation, setPresentation] = useState<'note' | 'memo' | undefined>(
      scope === 'memo' ? 'memo' : library ? 'note' : undefined,
    ),
    [libraryId, setLibraryId] = useState<string | undefined>(library),
    [filter, setFilter] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query), 200);
    return () => clearTimeout(timer);
  }, [query]);
  const hasSearch = !!debounced.trim() || !!presentation || !!libraryId;
  const results = usePagedQuery<Document, DocumentCursor>(
    (cursor) =>
      hasSearch ? repo.page({ query: debounced, presentation, libraryId }, cursor) : Promise.resolve({ items: [] }),
    [repo, debounced, presentation, libraryId],
  );
  const resultCount = useQuery(
    () => (hasSearch ? repo.count({ query: debounced, presentation, libraryId }) : Promise.resolve(0)),
    [repo, debounced, presentation, libraryId],
  );
  const extras = useQuery(
    async () => ({
      history: await repo.searchHistory(),
      recent: await repo.recentBrowsing(),
      libraries: await repo.libraries(),
    }),
    [repo],
  );
  const history = extras.data?.history ?? [];
  const libraries =
    extras.data?.libraries.filter(
      (k) =>
        !presentation &&
        (!libraryId || libraryId === k.id) &&
        normalizeSearch(`${k.name} ${k.description}`).includes(normalizeSearch(debounced.trim())),
    ) ?? [];
  const searchHint = libraryId ? '搜索此知识库' : presentation === 'memo' ? '搜索小记' : presentation === 'note' ? '搜索笔记' : '搜索笔记、小记和知识库';
  const openDocument = (document: Document) =>
    perform(async () => {
      if (query.trim()) await repo.recordSearch(query);
      const block = searchHit(document.content.payload, debounced).blockId || '';
      if (document.presentation === 'memo') {
        await repo.recordView(document.id);
        setMemo({ document, block });
      } else {
        router.push({ pathname: '/document/[id]', params: { id: document.id, edit: '1', block } });
      }
      extras.refresh();
    });
  return (
    <Page
      back
      virtualized
      preserveListInstance
      onEndReached={results.loadMore}
      listKey={JSON.stringify([debounced, presentation, libraryId])}
      title="搜索"
      contentStyle={{ gap: 0 }}
      overlays={
        <>
          <MemoComposer
            visible={!!memo}
            document={memo?.document}
            targetBlock={memo?.block}
            onClose={() => setMemo(undefined)}
            onSaved={() => {
              results.refresh();
              resultCount.refresh();
              extras.refresh();
            }}
          />
          <Sheet visible={filter} title="搜索范围" onClose={() => setFilter(false)}>
            {[
              { label: '全部内容', value: undefined },
              { label: '笔记', value: 'note' as const },
              { label: '小记', value: 'memo' as const },
            ].map((item) => (
              <SettingsChoice title={item.label} selected={presentation === item.value}
                key={item.label}
                onPress={() => {
                  setPresentation(item.value);
                  if (item.value === 'memo') setLibraryId(undefined);
                }}
              />
            ))}
            {presentation !== 'memo' && (
              <>
                <Text style={{ color: c.muted, marginTop: 14, fontSize: 12 }}>知识库</Text>
                <SettingsChoice title="全部知识库" selected={!libraryId} onPress={() => setLibraryId(undefined)} />
                {extras.data?.libraries.map((k) => (
                  <SettingsChoice key={k.id} title={k.name} selected={libraryId === k.id}
                    leading={<LibraryMark id={k.id} value={k.cover} size={22} />} onPress={() => setLibraryId(k.id)} />
                ))}
              </>
            )}
            <Button primary onPress={() => setFilter(false)}>完成</Button>
          </Sheet>
        </>
      }
    >
      <View key="search-input" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            height: 44,
            paddingHorizontal: 12,
            borderRadius: 10,
            backgroundColor: c.field,
          }}
        >
          <SearchIcon size={19} color={c.muted} strokeWidth={1.5} />
          <TextInput
            autoFocus
            ref={input}
            submitBehavior="submit"
            accessibilityLabel={searchHint}
            placeholder={searchHint}
            placeholderTextColor={c.muted}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() =>
              perform(async () => {
                await repo.recordSearch(query);
                extras.refresh();
              })
            }
            returnKeyType="search"
            style={{ flex: 1, minWidth: 0, color: c.text, fontSize: 15, marginLeft: 9, paddingVertical: 0 }}
          />
          {!!query && (
            <Pressable
              accessibilityLabel="清空搜索" hitSlop={10}
              onPress={() => {
                setQuery('');
                input.current?.focus();
              }}
            >
              <X size={16} color={c.muted} />
            </Pressable>
          )}
        </View>
        {!!query && (
          <Pressable
            accessibilityLabel="筛选搜索范围"
            onPress={() => setFilter(true)}
            style={{ width: 32, height: 44, justifyContent: 'center', alignItems: 'center' }}
          >
            <ListFilter size={19} color={c.icon} />
          </Pressable>
        )}
      </View>
      {extras.error && (
        <Empty title="读取失败" detail={extras.error} action={<Button onPress={extras.refresh}>重试</Button>} />
      )}
      {!query && !presentation && !libraryId ? (
        <View>
          {!!history.length && (
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingTop: 26 }}>
              <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 9 }}>
                {history.map((h) => (
                  <Pressable
                    key={h.query}
                    onPress={() => setQuery(h.query)}
                    style={{
                      flexDirection: 'row',
                      gap: 6,
                      alignItems: 'center',
                      height: 34,
                      paddingHorizontal: 12,
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: c.line,
                      backgroundColor: c.mix('#ffffffcc', '#ffffff0a'),
                    }}
                  >
                    <Clock3 size={12} strokeWidth={1.5} color={c.muted} />
                    <Text style={{ fontSize: 12, color: c.mix('#686c64', '#989898') }}>{h.query}</Text>
                  </Pressable>
                ))}
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="清除搜索记录"
                hitSlop={8}
                onPress={() =>
                  perform(async () => {
                    await repo.clearSearchHistory();
                    notify('搜索记录已清除');
                    extras.refresh();
                  })
                }
                style={{ minHeight: 34, justifyContent: 'center' }}
              >
                <Text style={{ color: c.muted, fontSize: 12 }}>清除</Text>
              </Pressable>
            </View>
          )}
          {extras.data && (
            <RecentBrowsing
              libraries={extras.data.libraries}
              entries={extras.data.recent}
              onClear={() =>
                perform(async () => {
                  await repo.clearRecentBrowsing();
                  notify('浏览记录已清除');
                  extras.refresh();
                })
              }
              onOpen={(entry) =>
                perform(async () => {
                  if (entry.kind === 'library') router.push(`/library/${entry.id}`);
                  else {
                    const document = await repo.get(entry.id);
                    if (document) openDocument(document);
                  }
                })
              }
            />
          )}
        </View>
      ) : (
        <>
          <View style={{ paddingTop: 22 }}>
            <Text style={{ color: c.muted, fontSize: 12, marginBottom: 9 }}>
              {(resultCount.data ?? 0) + libraries.length} 个结果
            </Text>
            {(presentation || libraryId) && (
              <Button
                subtle
                onPress={() => {
                  setPresentation(undefined);
                  setLibraryId(undefined);
                }}
              >
                清除筛选
              </Button>
            )}
            {results.error && (
              <Empty title="搜索失败" detail={results.error} action={<Button onPress={results.refresh}>重试</Button>} />
            )}
          </View>
          {libraries.map((library) => (
            <Pressable
              key={library.id}
              accessibilityRole="button"
              onPress={() =>
                perform(async () => {
                  await repo.recordSearch(query);
                  extras.refresh();
                  router.push(`/library/${library.id}`);
                })
              }
              style={{
                minHeight: 86,
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                borderBottomWidth: 1,
                borderColor: c.line,
              }}
            >
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 12,
                  backgroundColor: c.soft,
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <LibraryMark id={library.id} value={library.cover} size={22} />
              </View>
              <View style={{ flex: 1, gap: 4 }}>
                <Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>{library.name}</Text>
                <Text numberOfLines={1} style={{ color: c.body, fontSize: 12 }}>
                  {library.description || '暂无简介'}
                </Text>
                <Text style={{ color: c.muted, fontSize: 12 }}>知识库 · {library.count} 篇笔记</Text>
              </View>
              <FigmaIcon name="chevron" size={14} color={c.muted} />
            </Pressable>
          ))}
          {results.data?.map((d) => (
            <ResultRow
              key={d.id}
              document={d}
              snippet={searchHit(d.content.payload, debounced).snippet}
              detailed
              onPress={() => openDocument(d)}
            />
          ))}
          {query === debounced &&
            !!extras.data &&
            !results.loading &&
            !results.error &&
            !results.data?.length &&
            !libraries.length && (
              <Empty
                scene="search"
                title="没有找到相关内容"
                detail="换一个关键词试试，或清除搜索查看最近浏览。"
                action={
                  <Button
                    onPress={() => {
                      setQuery('');
                      setDebounced('');
                      setPresentation(undefined);
                      setLibraryId(undefined);
                    }}
                  >
                    清除搜索
                  </Button>
                }
              />
            )}
          {results.hasMore && (
            <Button subtle disabled={results.loading} onPress={results.loadMore}>
              {results.loading ? '加载中…' : '加载更多'}
            </Button>
          )}
        </>
      )}
    </Page>
  );
}
