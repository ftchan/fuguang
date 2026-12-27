import {emptyTrashWithAttachments} from '../storage/attachments';
import { Text } from '../ui/Typography';
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useQuery, useRepository } from '../storage/hooks';
import { Button, Empty, Page, perform } from '../ui/components';
import { SettingsLine } from '../ui/Settings';
import { ConfirmDialog, type ConfirmRequest } from '../ui/ConfirmDialog';
import { FigmaIcon } from '../ui/FigmaIcon';
import { notify } from '../ui/notices';
import { useTheme } from '../ui/theme';
export default function Trash() {
  const repo = useRepository(), c = useTheme(), lock = useRef(false), [busy, setBusy] = useState(false), [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const query = useQuery(async () => ({ libraries: await repo.libraries(true), documents: await repo.list({ trash: true }), active: await repo.libraries() }), [repo]);
  const run = (action: () => Promise<void>) => perform(async () => { if (lock.current) return; lock.current = true; setBusy(true); try { await action(); } finally { lock.current = false; setBusy(false); query.refresh(); } });
  const askPurge = (documents: string[], libraries: string[], itemTitle?: string) => {
    const result = itemTitle ? '已永久删除' : '回收站已清空';
    setConfirm({
      title: itemTitle ?? '清空回收站？',
      message: itemTitle
        ? '正文、附件引用和历史版本将从回收站永久移除，无法恢复。'
        : `将永久删除回收站中的全部 ${documents.length + libraries.length} 项内容，包括正文、附件引用和历史版本。删除后无法恢复。`,
      confirmLabel: itemTitle ? '永久删除' : '确认清空',
      onConfirm: () => run(async () => {
        const cleared = await emptyTrashWithAttachments(repo, documents, libraries);
        notify(cleared ? result : `${result}，附件缓存暂未清理`);
      }),
    });
  };
  const libraries = new Map([...(query.data?.active ?? []), ...(query.data?.libraries ?? [])].map(k => [k.id, k]));
  const deletedLibraries = new Set(query.data?.libraries.map(k => k.id));
  const count = (query.data?.documents.length ?? 0) + (query.data?.libraries.length ?? 0);
  const clearAction = query.data && count > 0 && !query.error ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="清空回收站"
      disabled={busy}
      onPress={() => {
        if (query.data) askPurge(query.data.documents.map(d => d.id), query.data.libraries.map(k => k.id));
      }}
      style={{ minHeight: 44, paddingHorizontal: 8, justifyContent: 'center', opacity: busy ? .4 : 1 }}
    >
      <Text style={{ color: c.danger, fontSize: 14 }}>清空回收站</Text>
    </Pressable>
  ) : null;
  return <Page virtualized back title="回收站" action={clearAction} contentStyle={{ gap: 0, paddingHorizontal: 20 }} overlays={confirm && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}>
    {query.error && <Empty title="读取失败" detail={query.error} action={<Button onPress={query.refresh}>重试</Button>} />}
    {!!query.data?.libraries.length && <><Text style={{ color: c.muted, fontSize: 13, marginTop: 20, marginBottom: 8 }}>知识库</Text>{query.data.libraries.map((library) => <View key={library.id}><SettingsLine title={library.name} detail="知识库及其中内容"><Pressable accessibilityLabel={`恢复知识库 ${library.name}`} disabled={busy} onPress={() => run(async () => { await repo.restoreLibrary(library.id); notify('知识库已恢复'); })} hitSlop={10}><Text style={{ color: c.accent, fontSize: 13 }}>恢复</Text></Pressable><Pressable accessibilityLabel={`永久删除知识库 ${library.name}`} disabled={busy} onPress={() => askPurge([], [library.id], '永久删除知识库？')} style={{ padding: 8 }}><FigmaIcon name="trash" size={17} color={c.danger} /></Pressable></SettingsLine></View>)}</>}
    {!!query.data?.documents.length && <><Text style={{ color: c.muted, fontSize: 13, marginTop: 20, marginBottom: 8 }}>文档</Text>{query.data.documents.map((document) => {
      const libraryDeleted = document.knowledgeBaseId !== null && deletedLibraries.has(document.knowledgeBaseId);
      const from = document.knowledgeBaseId === null ? '小记' : libraries.get(document.knowledgeBaseId)?.name ?? '原知识库';
      return <View key={document.id}><SettingsLine title={document.title || (document.presentation === 'memo' ? '无标题小记' : '无标题笔记')} detail={`${from}${libraryDeleted ? ' · 请先恢复知识库' : ''}`}><Pressable accessibilityLabel={`恢复 ${document.title || '文档'}`} disabled={busy || libraryDeleted} onPress={() => run(async () => { await repo.restoreDocument(document.id); notify(document.presentation === 'memo' ? '小记已恢复' : '笔记已恢复'); })} hitSlop={10} style={{ opacity: libraryDeleted ? .35 : 1 }}><Text style={{ color: c.accent, fontSize: 13 }}>恢复</Text></Pressable><Pressable accessibilityLabel={`永久删除 ${document.title || '文档'}`} disabled={busy} onPress={() => askPurge([document.id], [], '永久删除文档？')} style={{ padding: 8 }}><FigmaIcon name="trash" size={17} color={c.danger} /></Pressable></SettingsLine></View>;
    })}</>}
    {query.data && !query.error && !count && <Empty scene="trash" title="回收站为空" />}
  </Page>;
}
