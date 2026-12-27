import { strToU8 } from 'fflate';
import type { SyncProvider, WriteCondition, RemoteObject } from './SyncProvider';
import { HttpSession, array, endpoint, keyParts, normalizePrefix, requireStatus, uriEncode, xml, type SyncFetch } from './http';
export interface WebDAVConfig { url: string; prefix: string; allowHttp: boolean }
export interface WebDAVSecrets { username: string; password: string }
function base64(bytes: Uint8Array) {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'; let result = '';
  for (let i = 0; i < bytes.length; i += 3) { const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0); result += alphabet[n >>> 18] + alphabet[(n >>> 12) & 63] + (i + 1 < bytes.length ? alphabet[(n >>> 6) & 63] : '=') + (i + 2 < bytes.length ? alphabet[n & 63] : '='); }
  return result;
}
export class WebDAVProvider implements SyncProvider {
  private readonly base: URL; private readonly prefix: string; private readonly http: HttpSession; private readonly auth: string;
  private readonly directories = new Set<string>();
  constructor(readonly config: WebDAVConfig, secrets: WebDAVSecrets, fetcher: SyncFetch, signal?: AbortSignal) {
    this.base = endpoint(config.url, config.allowHttp); this.base.pathname = this.base.pathname.replace(/\/*$/, '/');
    this.prefix = normalizePrefix(config.prefix); this.http = new HttpSession(fetcher, signal);
    if (!secrets.username || !secrets.password || /[:\r\n]/.test(secrets.username) || /[\r\n]/.test(secrets.password)) throw new Error('请填写有效的 WebDAV 用户名和应用密码');
    this.auth = `Basic ${base64(strToU8(`${secrets.username}:${secrets.password}`))}`;
  }
  private url(key: string, folder = false) {
    const path = [...keyParts(this.prefix), ...keyParts(key)].map(uriEncode).join('/');
    return new URL(path + (folder && path ? '/' : ''), this.base).toString();
  }
  private request(key: string, method: string, bytes?: Uint8Array, headers: Record<string, string> = {}, folder = false) {
    return this.http.request(this.url(key, folder), method, { authorization: this.auth, ...headers }, bytes, method === 'PROPFIND' ? 16 * 1024 * 1024 : undefined);
  }
  private async ensureParents(key: string) {
    const parts = [...keyParts(this.prefix), ...keyParts(key).slice(0, -1)];
    for (let index = 1; index <= parts.length; index++) {
      const relative = parts.slice(0, index).map(uriEncode).join('/') + '/';
      if (this.directories.has(relative)) continue;
      const result = await this.http.request(new URL(relative, this.base).toString(), 'MKCOL', { authorization: this.auth });
      requireStatus(result.status, [200, 201, 204, 405]); this.directories.add(relative);
    }
  }
  async matches(key: string, tag: string, size: number) {
    const result = await this.request(key, 'HEAD');
    return result.status === 200 && result.etag === tag && result.length === size;
  }
  async read(key: string) { const result = await this.request(key, 'GET'); requireStatus(result.status, [200]); return { bytes: result.bytes, etag: result.etag }; }
  async write(key: string, bytes: Uint8Array, condition?: WriteCondition) {
    await this.ensureParents(key);
    const headers: Record<string, string> = { 'content-type': 'application/octet-stream' };
    if (condition?.ifMatch) headers['if-match'] = condition.ifMatch;
    if (condition?.ifNoneMatch) headers['if-none-match'] = '*';
    const result = await this.request(key, 'PUT', bytes, headers); requireStatus(result.status, [200, 201, 204]);
    return { etag: result.etag || (await this.read(key)).etag };
  }
  async list(prefix: string, cursor?: string) {
    let queue = [prefix.endsWith('/') ? keyParts(prefix).join('/') : keyParts(prefix).slice(0, -1).join('/')];
    if (cursor) {
      let value: unknown; try { value = JSON.parse(cursor); } catch { throw new Error('WebDAV 分页位置无效'); }
      if (!Array.isArray(value) || value.length > 10000 || value.some(key => typeof key !== 'string')) throw new Error('WebDAV 分页位置无效');
      queue = value.map(key => keyParts(key).join('/'));
    }
    const objects: RemoteObject[] = [], seen = new Set<string>();
    const rootPath = decodeURIComponent(new URL(this.url('', true)).pathname).replace(/\/*$/, '/');
    while (queue.length && objects.length < 1000) {
      const folder = queue.shift()!;
      if (seen.has(folder)) continue; seen.add(folder);
      const result = await this.request(folder, 'PROPFIND', strToU8('<d:propfind xmlns:d="DAV:"><d:prop><d:getetag/><d:getcontentlength/><d:resourcetype/></d:prop></d:propfind>'), { depth: '1', 'content-type': 'application/xml; charset=utf-8' }, true);
      requireStatus(result.status, [200, 207]);
      const data = xml(result.bytes)?.multistatus;
      if (!data) throw new Error('WebDAV 返回了无效的目录列表');
      for (const item of array<any>(data.response)) {
        const url = new URL(String(item.href), this.url(folder, true));
        const path = decodeURIComponent(url.pathname);
        if (url.origin !== this.base.origin || !path.startsWith(rootPath)) throw new Error('WebDAV 返回了同步目录以外的对象');
        const key = path.slice(rootPath.length).replace(/\/$/, '');
        keyParts(key);
        if (!key || key === folder) continue;
        const property = array<any>(item.propstat).find(p => /\s200\s/.test(String(p.status)))?.prop;
        if (!property) continue;
        const resource = property.resourcetype;
        if (resource && typeof resource === 'object' && 'collection' in resource) { if (!seen.has(key)) queue.push(key); }
        else if (key.startsWith(prefix)) objects.push({ key, etag: String(property.getetag ?? ''), size: Number(property.getcontentlength) || 0 });
      }
    }
    return { objects, cursor: queue.length ? JSON.stringify(queue) : undefined };
  }
  async delete(key: string, condition?: { ifMatch: string }) { const result = await this.request(key, 'DELETE', undefined, condition ? { 'if-match': condition.ifMatch } : {}); requireStatus(result.status, [200, 204, 404]); }
}
