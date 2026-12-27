import { AssetRepository } from '../storage/AssetRepository';
import type { ContentNode } from '../domain/document';
import * as Clipboard from 'expo-clipboard';
import { router } from 'expo-router';
import type { DocumentRepository } from '../storage/DocumentRepository';
import { internalLink, parseInternalLink } from '@yumo/core/domain/knowledge.ts';
import type { EditorAdapter } from './EditorAdapter';
export function handleKnowledgeMessage(data: any, repo: DocumentRepository, adapter: EditorAdapter, sourceId: string, flush: () => Promise<unknown> = async () => {}) {
  if (data.type !== 'shiye-knowledge') return false;
  const { requestId, action, address, text } = data;
  if (typeof requestId !== 'string' || requestId.length > 100) return true;
  void (async () => {
    let value: unknown;
    try {
      if (action === 'backlinks') value = await repo.backlinks(sourceId);
      else if (action === 'copy') {
        if (!parseInternalLink(text)) throw new Error('链接无效');
        await Clipboard.setStringAsync(text); value = true;
      } else {
        const valid = address && parseInternalLink(internalLink(address));
        if (!valid) throw new Error('链接无效');
        if (action === 'reference') {
          const reference = await repo.reference(valid);
          if (reference.node) {
            const ids: string[] = []; const collect = (node: ContentNode) => { if (typeof node.attrs?.assetId === 'string') ids.push(node.attrs.assetId); node.content?.forEach(collect); }; collect(reference.node);
            const assets = await new AssetRepository(repo.db).resolve(ids);
            const map = (node: ContentNode): ContentNode => ({ ...node, attrs: node.type === 'image' ? { ...node.attrs, src: assets[String(node.attrs?.assetId)] || '' } : node.attrs, content: node.content?.map(map) });
            reference.node = map(reference.node);
          }
          value = reference;
        }
        else if (action === 'open') {
          const target = await repo.get(valid.documentId);
          if (!target || target.deletedAt !== null) throw new Error('文档未同步或已删除');
          await flush();
          router.push({ pathname: '/document/[id]', params: { id: valid.documentId, block: valid.blockId || '', edit: valid.version === 'draft' ? '1' : '0' } });
          value = true;
        } else throw new Error('未知引用操作');
      }
      await adapter.execute('knowledgeReply', { value: JSON.stringify({ requestId, value }) });
    } catch (error) { await adapter.execute('knowledgeReply', { value: JSON.stringify({ requestId, error: String(error) }) }).catch(() => {}); }
  })();
  return true;
}
