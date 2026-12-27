import { connectionError } from './connectionError';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { strFromU8 } from 'fflate';
import { SyncHttpError } from './SyncProvider';

export type SyncFetch = (url: string, init: RequestInit) => Promise<Response>;
export function endpoint(value: string, allowHttp = false) {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error('请输入完整的服务 URL'); }
  if (!['https:', ...(allowHttp ? ['http:'] : [])].includes(url.protocol)) throw new Error('服务地址需使用 HTTPS；内网 HTTP 需要显式开启');
  if (url.username || url.password || url.search || url.hash) throw new Error('服务 URL 不应包含账号、密码、查询参数或片段');
  return url;
}
export const uriEncode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
export function keyParts(key: string) {
  if (key.includes('\\') || /[\x00-\x1f]/.test(key) || key.split('/').some(part => part === '.' || part === '..')) throw new Error('同步路径无效');
  return key.split('/').filter(Boolean);
}
export function normalizePrefix(value: string) { return keyParts(value.trim()).join('/'); }
export function xml(bytes: Uint8Array): any {
  const text = strFromU8(bytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(text) || XMLValidator.validate(text) !== true) throw new Error('服务器返回了无效 XML');
  return new XMLParser({ removeNSPrefix: true, parseTagValue: false, processEntities: true, ignoreAttributes: false, trimValues: false }).parse(text);
}
export const array = <T>(value: T | T[] | undefined): T[] => value === undefined ? [] : Array.isArray(value) ? value : [value];

export class HttpSession {
  constructor(private readonly fetcher: SyncFetch, private readonly signal?: AbortSignal) {}
  async request(url: string, method: string, headers: Record<string, string>, body?: Uint8Array, maxBytes = 128 * 1024 * 1024) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (this.signal?.aborted) throw new Error('同步已取消');
    this.signal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, 30000);
    let receivedResponse = false;
    try {
      const response = await this.fetcher(url, { method, headers, body: body ? (body.buffer instanceof ArrayBuffer && body.byteOffset === 0 && body.byteLength === body.buffer.byteLength ? body.buffer : body.slice().buffer as ArrayBuffer) : undefined, redirect: 'error', signal: controller.signal });
      receivedResponse = true;
      if (response.status >= 300 && response.status < 400) {
        const region = response.headers.get('x-amz-bucket-region') ?? '';
        throw new Error(`Endpoint 返回重定向（HTTP ${response.status}），请填写最终服务地址${/^[a-zA-Z0-9-]{1,63}$/.test(region) ? `；服务端提示 Region：${region}` : ''}`);
      }
      if (response.url && new URL(response.url).origin !== new URL(url).origin) throw new Error('服务跳转至其他地址，已停止同步');
      const length = Number(response.headers.get('content-length'));
      if (Number.isFinite(length) && length > maxBytes) throw new Error('远端对象过大，已停止下载');
      // Always consume the body inside the timeout. Read it with an actual byte bound.
      const chunks: Uint8Array[] = []; let total = 0;
      if (response.body?.getReader) {
        const reader = response.body.getReader();
        try { for (;;) { const { done, value } = await reader.read(); if (done) break; total += value.length; if (total > maxBytes) { await reader.cancel(); throw new Error('远端对象过大，已停止下载'); } chunks.push(value); } }
        finally { reader.releaseLock(); }
      } else {
        const bytes = new Uint8Array(await response.arrayBuffer()); total = bytes.length;
        if (total > maxBytes) throw new Error('远端对象过大，已停止下载'); chunks.push(bytes);
      }
      const bytes = chunks.length === 1 ? chunks[0] : new Uint8Array(total); let offset = 0;
      if (chunks.length > 1) for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
      return { status: response.status, bytes, length, checksum: response.headers.get('x-amz-checksum-sha256'), etag: response.headers.get('etag')?.trim() ?? '' };
    } catch (error) {
      if (controller.signal.aborted) throw new Error(this.signal?.aborted ? '同步已取消' : `请求超过30秒仍未完成，已停止等待；请求地址：${new URL(url).origin}`);
      if (receivedResponse && error instanceof Error && /重定向|跳转|过大/.test(error.message)) throw error;
      throw connectionError(error, url, Object.entries(headers).filter(([name]) => /authorization|token/i.test(name)).map(([, value]) => value));
    } finally { clearTimeout(timer); this.signal?.removeEventListener('abort', abort); }
  }
}
export function requireStatus(status: number, allowed: number[]) { if (!allowed.includes(status)) throw new SyncHttpError(status); }
