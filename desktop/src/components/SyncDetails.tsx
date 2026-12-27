import {ModalPresence} from './ModalPresence'
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card"
import { Badge } from "./ui/badge"
import { useSync } from '../services/sync';
import { useState } from 'react';
import { repo, changed } from '../services/data';
import { useQuery } from '../services/hooks';
import { Action, Sheet, SettingSection } from './Design';
import { extractText, type Document } from '@yumo/core/domain/document.ts';
const states: Record<string,string> = { uploading:'中断待重试',queued:'待同步',pending_apply:'已传输，待应用',synced:'已同步',error:'失败，可重试' };
export function SyncDetails({ notify, onApply, disabled }: { notify(text: string): void; onApply(): void; disabled: boolean }) {
  const running = useSync(s => s.running);
  const query = useQuery(() => repo.syncOverview(), [running]);
  const [rebuilding, setRebuilding] = useState(false);
  const [comparison,setComparison] = useState<{ id:string; original:Document; copy:Document }>();
  const resolve = async (choice: 'both'|'original'|'copy') => {
    if (!comparison) return;
    try { await repo.resolveConflict(comparison.id,choice,{originalRevision:comparison.original.revision,copyRevision:comparison.copy.revision}); setComparison(undefined); changed(); } catch(error) { notify(String(error)); }
  };
  return <>
    <SettingSection title="本机同步任务">
      <div className="sync-task-summary">
        <div className="sync-task-badges">{running ? "同步结束后更新任务统计" : query.error ? <span className="inline-error">同步任务加载失败</span> : !query.data ? "正在加载同步任务…" : query.data.tasks.length ? query.data.tasks.map(row=><Badge variant="secondary" key={row.state}>{states[row.state] || row.state} {row.count}</Badge>) : "内容已保存在本机，首次同步时建立队列"}</div>
        <p>未发布的小记输入草稿仅保存在本机。发布状态与同步状态分别记录。</p>
      </div>
      <div className="sync-maintenance-row">
        <div><strong>本地定位索引</strong><p>重新建立笔记内容的本地定位索引。</p></div>
        <Action variant="outline" className="sync-maintenance-action" disabled={disabled || rebuilding} onClick={()=>{
          setRebuilding(true);
          void repo.rebuildBlockIndexes().then(()=>notify("本地定位索引已重建")).catch(error=>notify(String(error))).finally(()=>setRebuilding(false));
        }}>{rebuilding ? "正在重建…" : "重建本地定位索引"}</Action>
      </div>
      <div className="sync-maintenance-row">
        <div><strong>已下载内容</strong><p>将待处理的同步内容应用到本机。</p></div>
        <Action variant="outline" className="sync-maintenance-action" disabled={disabled || rebuilding} onClick={onApply}>应用已下载内容</Action>
      </div>
    {query.data?.conflicts.map(row=><Action className="setting-row" key={row.id} onClick={()=>void Promise.all([repo.get(row.documentId),repo.get(row.copyId)]).then(([original,copy])=>{if(original&&copy)setComparison({id:row.id,original,copy});}).catch(e=>notify(String(e)))}>查看冲突：{row.title || '无标题笔记'}</Action>)}
    </SettingSection>
    <ModalPresence>{comparison && <Sheet closing={false} title="比较冲突内容" onClose={()=>setComparison(undefined)}
      footer={<>
        <Action variant="secondary" onClick={()=>void resolve('both')}>保留两份</Action>
        <Action variant="secondary" onClick={()=>void resolve('original')}>采用当前文档</Action>
        <Action variant="default" onClick={()=>void resolve('copy')}>采用副本为草稿</Action>
      </>}>
      <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))',gap:16}}>{[comparison.original,comparison.copy].map((doc,index)=><Card key={doc.id}><CardHeader><CardTitle>{index ? '保留的冲突副本' : '当前文档'}</CardTitle></CardHeader><CardContent><strong>{doc.title}</strong><pre style={{whiteSpace:'pre-wrap',maxHeight:'45vh',overflow:'auto'}}>{extractText(doc.content.payload)}</pre></CardContent></Card>)}</div>
      <p>采用副本只更新当前文档草稿；两份文档和历史都会保留。</p>

    </Sheet>}</ModalPresence>
  </>;
}
