import type { DocumentRepository } from '@yumo/core/storage/DocumentRepository.ts';
import type { SyncProvider } from './SyncProvider';
import { testConnection } from './testConnection';
export const syncStateKey = (target: string, provider: SyncProvider) => provider.journalV2 ? `${target}:cos-v2` : target;
export async function probeCapabilities(repo: DocumentRepository, target: string, provider: SyncProvider) {
  // A capability claim is not trusted from a restored backup; actively probe each run.
  await testConnection(provider);
  await repo.setPreference(`syncCapabilities:${target}`, { version: 1, protocol: provider.journalV2 ? 'cos-v2' : 'etag-v1', checkedAt: Date.now() });
}
export async function migrateCOSStateKey(repo: DocumentRepository, target: string) {
  const journal = await repo.preference<any>(`syncJournal:${target}`, null);
  const next = await repo.preference<any>(`syncJournal:${target}:cos-v2`, null);
  if (journal?.version === 2 && !next) await repo.db.withExclusiveTransactionAsync(async tx => {
    for (const prefix of ['syncJournal','syncBase']) {
      const row = await tx.getFirstAsync<{value:string}>('SELECT value FROM preferences WHERE key=?', `${prefix}:${target}`);
      if (row) await tx.runAsync('INSERT OR IGNORE INTO preferences VALUES(?,?)', `${prefix}:${target}:cos-v2`,row.value);
    }
  });
}
