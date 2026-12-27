import { useSyncRuntime } from '../sync/SyncService';
import { useState } from 'react';
import { View } from 'react-native';
import { Text } from './Typography';
import { Button, Sheet, perform } from './components';
import { SettingsSection, SettingsLine } from './Settings';
import { useQuery, useRepository } from '../storage/hooks';
import { notifyDataChanged } from '../storage/changes';
import { extractText, type Document } from '../domain/document';
const states: Record<string,string> = { uploading:'中断待重试',queued:'待同步',pending_apply:'已传输，待应用',synced:'已同步',error:'失败，可重试' };
export function SyncDetails() {
  const running = useSyncRuntime(s => s.running);
  const repo = useRepository(), query = useQuery(()=>repo.syncOverview(),[repo,running]);
  const [comparison,setComparison] = useState<{id:string;original:Document;copy:Document}>();
  const resolve = (choice:'both'|'original'|'copy') => perform(async()=>{if(comparison){await repo.resolveConflict(comparison.id,choice,{originalRevision:comparison.original.revision,copyRevision:comparison.copy.revision});setComparison(undefined);notifyDataChanged();query.refresh();}});
  return <><SettingsSection title="本机同步任务" footnote="未发布的小记输入草稿仅保存在本机；发布状态与同步状态分别记录。">
    <SettingsLine title={running ? "同步结束后更新任务统计" : query.data?.tasks.map(row=>`${states[row.state] || row.state} ${row.count}`).join(' · ') || '已保存在本机，首次同步时建立队列'} />
    <SettingsLine title="重建本地定位索引" onPress={()=>perform(async()=>{await repo.rebuildBlockIndexes();query.refresh();})} />
    {query.data?.conflicts.map(row=><SettingsLine key={row.id} title={`查看冲突：${row.title || '无标题笔记'}`} onPress={()=>perform(async()=>{const [original,copy]=await Promise.all([repo.get(row.documentId),repo.get(row.copyId)]);if(original&&copy)setComparison({id:row.id,original,copy});})} />)}
  </SettingsSection><Sheet visible={!!comparison} title="比较冲突内容" onClose={()=>setComparison(undefined)}>
    {comparison && <>{[comparison.original,comparison.copy].map((doc,index)=><View key={doc.id} style={{padding:12,gap:8}}><Text>{index ? '保留的冲突副本' : '当前文档'} · {doc.title}</Text><Text selectable>{extractText(doc.content.payload)}</Text></View>)}<Text>采用副本只更新草稿，两份文档和历史都会保留。</Text><Button onPress={()=>resolve('both')}>保留两份</Button><Button onPress={()=>resolve('original')}>采用当前文档</Button><Button onPress={()=>resolve('copy')}>采用副本为草稿</Button></>}
  </Sheet></>;
}
