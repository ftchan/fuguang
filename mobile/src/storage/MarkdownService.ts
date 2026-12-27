import { File, Paths } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import * as Sharing from 'expo-sharing';
import { strFromU8, strToU8 } from 'fflate';
import { extractArchive, writeArchive, type ArchiveEntry } from './ArchiveIO';
import { MarkdownCodec } from '../domain/MarkdownCodec';
import { canEdit, type ContentNode } from '../domain/document';
import { AssetRepository } from './AssetRepository';
import { DocumentRepository } from './DocumentRepository';

export class MarkdownService {
  private readonly codec = new MarkdownCodec();
  constructor(private readonly repo: DocumentRepository) {}
  async importFiles(libraryId = 'inbox') {
    const picked = await DocumentPicker.getDocumentAsync({ type: ['text/markdown', 'text/plain', 'application/zip', 'application/octet-stream'], multiple: true, copyToCacheDirectory: true });
    if (picked.canceled) return null;
    const warnings: string[] = [], ids: string[] = [];
    const assets = new AssetRepository(this.repo.db);
    for (const item of picked.assets) {
      const source = new File(item.uri);
      let extracted: Awaited<ReturnType<typeof extractArchive>> | undefined;
      try {
      if (item.name.toLowerCase().endsWith('.zip')) extracted = await extractArchive(source, { maxCompressed: 128 * 1024 * 1024, maxTotal: 128 * 1024 * 1024, maxEntry: 30 * 1024 * 1024, include: name => /\.(md|mdown|markdown|txt|jpe?g|png|webp|gif)$/i.test(name) });
      else if (source.size > 30 * 1024 * 1024) throw new Error('Markdown 文件过大，请拆分后导入');
      const files: Record<string, File> = extracted?.files ?? { [item.name]: source };
      const markdowns = Object.keys(files).filter(path => /\.md(?:own)?$|\.markdown$|\.txt$/i.test(path));
      if (!markdowns.length) { warnings.push(`${item.name} 中没有可导入的 Markdown 文件。`); continue; }
      for (const path of markdowns) {
        const directory = path.includes('/') ? path.slice(0, path.lastIndexOf('/') + 1) : '';
        const resolveImage = async (relative: string) => {
          if (/^[a-z]+:|^\/|\\/i.test(relative)) return null;
          const segments: string[] = [];
          for (const part of `${directory}${decodeURIComponent(relative)}`.split('/')) {
            if (part === '..') { if (!segments.length) return null; segments.pop(); }
            else if (part && part !== '.') segments.push(part);
          }
          const normalized = segments.join('/'), image = files[normalized];
          if (!image) return null;
          const ext = normalized.split('.').at(-1)?.toLowerCase();
          const mime = ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' } as Record<string, string>)[ext ?? ''];
          if (!mime) return null;
          return assets.importImage(image.uri, mime);
        };
        const decoded = await this.codec.decode(strFromU8(await files[path].bytes()), resolveImage);
        const title = path.split('/').at(-1)?.replace(/\.(md|markdown|mdown|txt)$/i, '') ?? '导入的笔记';
        ids.push(await this.repo.create('note', libraryId, title, decoded.content));
        warnings.push(...decoded.report.warnings.map(w => `${path}：${w}`));
      }
      } finally { extracted?.dispose(); }
    }
    return { count: ids.length, ids, warnings };
  }
  private async *selected(ids: string[]) { for (const id of ids) { const doc = await this.repo.get(id); if (doc) yield doc; } }
  async exportDocuments(documentIds?: string[]) {
    const documents = documentIds ? this.selected(documentIds) : this.repo.iterate();
    const warnings: string[] = [], emitted = new Set<string>();
    let count = 0;
    const repo = this.repo, codec = this.codec;
    async function* entries(): AsyncGenerator<ArchiveEntry> {
      for await (const document of documents) {
        count++;
        const name = `${document.title || '无标题笔记'}-${document.id}`.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
        if (!canEdit(document.content)) {
          yield { name: `${name}.json`, bytes: strToU8(JSON.stringify(document.content, null, 2)) };
          warnings.push(`${document.title}：格式不受支持，已原样导出 JSON。`); continue;
        }
        const ids = new Set<string>();
        const collect = (node: ContentNode) => { if (typeof node.attrs?.assetId === 'string') ids.add(node.attrs.assetId); node.content?.forEach(collect); };
        collect(document.content.payload);
        const imagePaths = new Map<string, string>();
        for (const id of ids) {
          const row = await repo.db.getFirstAsync<{ mime: string; relative_path: string }>('SELECT mime,relative_path FROM assets WHERE id=?', id);
          if (!row) { warnings.push(`${document.title}：附件 ${id} 不存在。`); continue; }
          const ext = row.mime.split('/')[1].replace('jpeg', 'jpg'), imagePath = `attachments/${id}.${ext}`;
          const file = new File(Paths.document, row.relative_path);
          if (!file.exists) { warnings.push(`${document.title}：无法读取附件 ${id}。`); continue; }
          imagePaths.set(id, imagePath);
          if (!emitted.has(imagePath)) { emitted.add(imagePath); yield { name: imagePath, file }; }
        }
        const converted = codec.encode(document.content, id => imagePaths.get(id) ?? `missing-asset-${id}`);
        yield { name: `${name}.md`, bytes: strToU8(converted.markdown) };
        warnings.push(...converted.report.warnings.map(w => `${document.title}：${w}`));
      }
      if (!count) throw new Error('还没有可导出的内容');
      if (warnings.length) yield { name: '转换报告.txt', bytes: strToU8(warnings.join('\n')) };
    }
    const file = new File(Paths.cache, `浮光笔记导出-${Date.now()}.zip`);
    await writeArchive(file, entries());
    await Sharing.shareAsync(file.uri, { mimeType: 'application/zip', dialogTitle: '导出 Markdown 与附件' });
    return { count, warnings };
  }
}
