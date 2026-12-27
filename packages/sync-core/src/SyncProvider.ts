export interface RemoteObject { key: string; etag: string; size: number }
export interface WriteCondition { ifMatch?: string; ifNoneMatch?: boolean }
export interface SyncProvider {
  prepareWrites?(keys: string[]): Promise<void>;
  matches?(key: string, tag: string, size: number): Promise<boolean>;
  checkConnection?(): Promise<void>;
  readonly journalV2?: boolean;
  read(key: string): Promise<{ bytes: Uint8Array; etag: string }>;
  write(key: string, bytes: Uint8Array, condition?: WriteCondition): Promise<{ etag: string }>;
  list(prefix: string, cursor?: string): Promise<{ objects: RemoteObject[]; cursor?: string }>;
  delete(key: string, condition?: { ifMatch: string }): Promise<void>;
}
export class SyncHttpError extends Error {
  constructor(readonly status: number, message?: string) {
    super(message ?? ({ 401: '账号或凭据无效', 403: '没有访问权限，请检查账号、签名区域或存储桶策略', 404: '远端对象不存在', 409: '远端发生并发变化，请重试', 412: '远端已变化，请重新同步', 429: '服务请求过于频繁，请稍后重试', 507: '远端存储空间不足' }[status] ?? `同步请求失败（HTTP ${status}）`));
  }
}
export const isMissing = (error: unknown) => error instanceof SyncHttpError && error.status === 404;
export const isConflict = (error: unknown) => error instanceof SyncHttpError && [409, 412].includes(error.status);
export function strongETag(etag: string) {
  if (!etag || /^W\//i.test(etag) || /[\r\n]/.test(etag)) throw new Error('服务未提供可用于并发保护的强 ETag，已停止同步');
  return etag;
}
