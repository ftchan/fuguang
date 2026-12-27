import { Text } from '../ui/Typography';
import { useState } from 'react';

import { useQuery, useRepository } from '../storage/hooks';
import { MarkdownService } from '../storage/MarkdownService';
import { Button, Page, Section, Sheet, perform } from '../ui/components';
import { useTheme } from '../ui/theme';

export default function Markdown() {
  const repo = useRepository(), c = useTheme(), [report, setReport] = useState(''), [busy, setBusy] = useState(false), [select, setSelect] = useState(false);
  const documents = useQuery(() => repo.summaries(), [repo]);
  const run = (action: () => Promise<{ count: number; warnings: string[] } | null>) => perform(async () => {
    setBusy(true);
    try { const result = await action(); if (result) { setReport(`已处理 ${result.count} 篇文档。${result.warnings.length ? `\n\n${result.warnings.join('\n')}` : '\n没有格式转换提示。'}`); documents.refresh(); } }
    finally { setBusy(false); }
  });
  return <Page back title="Markdown 导入与导出">
    <Button disabled={busy} onPress={() => run(() => new MarkdownService(repo).importFiles())}>导入文件</Button>
    <Button disabled={busy} onPress={() => run(() => new MarkdownService(repo).exportDocuments())}>导出全部内容</Button>
    <Button disabled={busy} onPress={() => setSelect(true)}>导出单篇</Button>
    {busy && <Text style={{ color: c.muted }}>正在处理本地文件…</Text>}
    {!!report && <Section title="转换报告"><Text selectable style={{ color: c.text, lineHeight: 24 }}>{report}</Text></Section>}
    <Sheet half virtualized visible={select} title="选择导出的文档" onClose={() => setSelect(false)}>{documents.data?.map(d => <Button key={d.id} onPress={() => { setSelect(false); run(() => new MarkdownService(repo).exportDocuments([d.id])); }}>{d.title || '无标题笔记'}</Button>)}</Sheet>
  </Page>;
}
