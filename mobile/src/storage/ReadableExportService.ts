import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { printToFileAsync } from 'expo-print';
import { readableHtml } from '../domain/ReadableExport';
import type { ContentNode } from '../domain/document';
import type { DocumentRepository } from './DocumentRepository';
import { AssetRepository } from './AssetRepository';
export class ReadableExportService {
  constructor(private readonly repo: DocumentRepository) {}
  async export(format: 'html' | 'pdf', ids?: string[]) {
    const documents = ids ? (await Promise.all(ids.map(id => this.repo.get(id)))).filter(d => d !== null) : await this.repo.list();
    if (!documents.length) throw new Error('还没有可导出的内容');
    if (!await Sharing.isAvailableAsync()) throw new Error('此设备不支持系统分享');
    const assetIds: string[] = [];
    const collect = (node: ContentNode) => { if (typeof node.attrs?.assetId === 'string') assetIds.push(node.attrs.assetId); node.content?.forEach(collect); };
    documents.forEach(d => collect(d.content.payload));
    const images = await new AssetRepository(this.repo.db).resolve(assetIds);
    const { html, warnings } = readableHtml(documents, images);
    for (const id of new Set(assetIds)) if (!images[id]) warnings.push(`附件 ${id} 不可用。`);
    let file: File;
    if (format === 'pdf') { const result = await printToFileAsync({ html }); file = new File(result.uri); }
    else { file = new File(Paths.cache, `浮光笔记导出-${Date.now()}.html`); await file.write(html); }
    await Sharing.shareAsync(file.uri, { mimeType: format === 'pdf' ? 'application/pdf' : 'text/html', dialogTitle: `导出 ${format.toUpperCase()}` });
    return { count: documents.length, warnings };
  }
}
