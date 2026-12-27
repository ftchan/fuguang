import { useState } from 'react';
import { Alert, View } from 'react-native';
import { router } from 'expo-router';
import { useRepository, useQuery } from '../storage/hooks';
import { Button, Field, perform } from './components';
import { Sections } from './Mobile';
import { useTheme } from './theme';
import { Text } from './Typography';
import { extractText, canEdit, type ContentEnvelope } from '../domain/document';
import { internalLink } from '@yumo/core/domain/knowledge.ts';

type Revision = { revision: number; created_at: number; title: string };
export function History({
  id,
  current,
  restore,
}: {
  id: string;
  current: number;
  restore(v: Revision, content: ContentEnvelope): Promise<void>;
}) {
  const repo = useRepository(),
    c = useTheme();
  const [limit, increase] = useState(30),
    [busy, lock] = useState(false);
  const query = useQuery(
    () =>
      repo.db.getAllAsync<Revision>(
        'SELECT revision,created_at,title FROM revisions WHERE document_id=? ORDER BY revision DESC LIMIT ?',
        id,
        limit,
      ),
    [repo, id, limit],
  );
  return (
    <>
      <Text style={{ color: c.muted, lineHeight: 22 }}>恢复为新草稿，已发布的版本保持不变。</Text>
      {query.error && <Button onPress={query.refresh}>读取失败，重试</Button>}
      {query.data?.map((row) => (
        <Button
          key={row.revision}
          disabled={busy || row.revision === current}
          onPress={() =>
            perform(async () => {
              const result = await repo.db.getFirstAsync<{ envelope: string }>(
                'SELECT envelope FROM revisions WHERE document_id=? AND revision=?',
                id,
                row.revision,
              );
              if (!result) throw Error('版本已不可用');
              const content: ContentEnvelope = JSON.parse(result.envelope);
              if (!canEdit(content)) throw Error('此版本无法编辑');
              Alert.alert(
                '恢复为草稿？',
                (row.title || '无标题笔记') + '\n' + extractText(content.payload).slice(0, 220),
                [
                  { text: '取消' },
                  {
                    text: '恢复',
                    onPress: () =>
                      perform(async () => {
                        lock(true);
                        try {
                          await restore(row, content);
                        } finally {
                          lock(false);
                        }
                      }),
                  },
                ],
              );
            })
          }
        >
          {row.revision === current ? '当前版本 · ' : ''}
          {new Date(row.created_at).toLocaleString('zh-CN')}
          {'\n'}
          {row.title || '无标题笔记'}
        </Button>
      ))}
      {query.data?.length === limit && <Button onPress={() => increase(limit + 30)}>加载更多</Button>}
    </>
  );
}

export function Outline({
  id,
  published,
  jump,
  close,
}: {
  id: string;
  published: boolean;
  jump(block: string): void;
  close(): void;
}) {
  const repo = useRepository(),
    c = useTheme(),
    [index, tab] = useState(0);
  const query = useQuery(
    async () => ({
      headings: (await repo.blocks(id, published ? 'published' : 'draft')).filter((x) => x.type === 'heading'),
      links: await repo.backlinks(id),
    }),
    [repo, id, published],
  );
  return (
    <>
      <Sections labels={['大纲', '反向链接']} index={index} onChange={tab} />
      {query.error && <Button onPress={query.refresh}>读取失败，重试</Button>}
      {index === 0
        ? query.data?.headings.map((h) => (
            <View key={h.blockId} style={{ paddingLeft: Math.max(0, h.level - 1) * 12 }}>
              <Button onPress={() => jump(h.blockId)}>{h.text || '无标题'}</Button>
            </View>
          ))
        : query.data?.links.map((link) => (
            <Button
              key={link.documentId + link.blockId}
              onPress={() => {
                close();
                router.push({
                  pathname: '/document/[id]',
                  params: { id: link.documentId, block: link.blockId ?? '', edit: '1' },
                });
              }}
            >
              {link.title || '无标题笔记'}
            </Button>
          ))}
      {query.data && !(index ? query.data.links : query.data.headings).length && (
        <Text style={{ color: c.muted, paddingVertical: 20 }}>{index ? '暂无反向链接' : '正文中还没有标题'}</Text>
      )}
    </>
  );
}

export function ReferencePicker({ id, insert }: { id: string; insert(value: string): void }) {
  const repo = useRepository(),
    [query, search] = useState(''),
    [index, tab] = useState(0),
    [note, select] = useState('');
  const results = useQuery(() => repo.summaries({ presentation: 'note', query, limit: 60 }), [repo, query]);
  const blocks = useQuery(
    async () => ({ id: note, items: note ? await repo.blocks(note, 'draft') : [] }),
    [repo, note],
  );
  const choose = (documentId: string, title: string, blockId?: string) => {
    const attrs = { documentId, blockId };
    insert(
      JSON.stringify(
        index === 0
          ? {
              type: 'text',
              text: title || '无标题笔记',
              marks: [{ type: 'link', attrs: { href: internalLink(attrs) } }],
            }
          : { type: index === 1 ? 'documentLink' : 'documentEmbed', attrs },
      ),
    );
  };
  return (
    <>
      <Field
        placeholder="搜索笔记或内容块"
        value={query}
        onChangeText={(v) => {
          search(v);
          select('');
        }}
      />
      <Sections labels={['内部链接', '引用', '嵌入']} index={index} onChange={tab} />
      {results.error && <Button onPress={results.refresh}>重试</Button>}
      {results.data
        ?.filter((d) => d.id !== id)
        .map((d) => (
          <View key={d.id}>
            <Button onPress={() => select(note === d.id ? '' : d.id)}>{d.title || '无标题笔记'}</Button>
            {note === d.id && (
              <View style={{ paddingLeft: 16 }}>
                <Button onPress={() => choose(d.id, d.title)}>选择整篇笔记</Button>
                {blocks.data?.id === note &&
                  blocks.data.items
                    .filter((b) => b.text.trim())
                    .map((b) => (
                      <Button key={b.blockId} onPress={() => choose(d.id, b.text.slice(0, 80), b.blockId)}>
                        {b.text.slice(0, 80)}
                      </Button>
                    ))}
              </View>
            )}
          </View>
        ))}
    </>
  );
}
