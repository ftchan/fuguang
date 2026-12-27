import * as SecureStore from 'expo-secure-store';
import * as Crypto from 'expo-crypto';
import { baseUrl, type Config, type Source } from '../domain/chat';
import type { DocumentRepository } from './DocumentRepository';

async function keyId(endpoint: string) {
  return 'mobile.ai.' + (await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, baseUrl(endpoint)));
}
export async function readKey(endpoint: string) {
  return (await SecureStore.getItemAsync(await keyId(endpoint))) ?? '';
}
export async function saveConfig(repo: DocumentRepository, config: Config, key: string) {
  const endpoint = baseUrl(config.endpoint);
  if (!config.model.trim()) throw Error('请填写模型名称');
  const id = await keyId(endpoint);
  if (key.trim()) await SecureStore.setItemAsync(id, key.trim());
  else await SecureStore.deleteItemAsync(id);
  const next = { ...config, endpoint, model: config.model.trim() };
  await repo.setPreference('mobile.ai.config', next);
  return next;
}

export async function resolveSources(repo: DocumentRepository, sources: Source[]) {
  const materials: string[] = [];
  for (const source of sources) {
    if (source.kind === 'file') {
      materials.push(source.name + '\n' + source.text);
      continue;
    }
    const docs =
      source.kind === 'library'
        ? await repo.summaries({ libraryId: source.id, presentation: 'note', order: 'recent', limit: 20 })
        : [await repo.get(source.id)];
    if (!docs.length) throw Error('所选知识库没有可用笔记');
    for (const doc of docs) {
      if (!doc || doc.deletedAt) throw Error('部分资料已不可用，请重新选择');
      materials.push(doc.title + '\n' + doc.searchText);
    }
  }
  return materials;
}
