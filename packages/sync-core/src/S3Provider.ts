import { hashBytes, payloadHash } from './payloadHash';
import { redactConnectionDetail } from './connectionError';
import { resolveTencentS3 } from './tencentS3';
import { validateS3 } from './S3Validation';
import { SyncHttpError } from './SyncProvider';
import { sha256 } from '@noble/hashes/sha2.js';
import { hmac } from '@noble/hashes/hmac.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { strToU8 } from 'fflate';
import type { SyncProvider, WriteCondition } from './SyncProvider';
import { HttpSession, array, endpoint, keyParts, normalizePrefix, uriEncode, xml, type SyncFetch } from './http';
export interface S3Config { vendor?: 'generic' | 'tencent'; bucketDomain?: boolean; endpoint: string; region: string; bucket: string; prefix: string; pathStyle: boolean; allowHttp: boolean }
export interface S3Secrets { accessKey: string; secretKey: string; sessionToken?: string }
export { hashBytes };

/** AWS's single-chunk SigV4 algorithm; accepts a fixed clock for reference-vector tests. */
export function signS3(url: URL, method: string, bytes: Uint8Array, region: string, secrets: S3Secrets, extra: Record<string, string> = {}, now = new Date()) {
  return signPayload(url, method, hashBytes(bytes), region, secrets, extra, now);
}

function signPayload(url: URL, method: string, bodyHash: string, region: string, secrets: S3Secrets, extra: Record<string, string>, now: Date) {
  const timestamp = now.toISOString().replace(/[:-]|\.\d{3}/g, ''), date = timestamp.slice(0, 8);
  const headers: Record<string, string> = { ...Object.fromEntries(Object.entries(extra).map(([name, value]) => [name.toLowerCase(), value])), host: url.host, 'x-amz-content-sha256': bodyHash, 'x-amz-date': timestamp };
  if (secrets.sessionToken) headers['x-amz-security-token'] = secrets.sessionToken;
  const names = Object.keys(headers).map(name => name.toLowerCase()).sort();
  const canonicalHeaders = names.map(name => `${name}:${headers[name].trim().replace(/\s+/g, ' ')}\n`).join('');
  const query = [...url.searchParams.entries()].map(([key, value]) => [uriEncode(key), uriEncode(value)]).sort(([ak, av], [bk, bv]) => ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0).map(([key, value]) => `${key}=${value}`).join('&');
  const request = [method, url.pathname, query, canonicalHeaders, names.join(';'), headers['x-amz-content-sha256']].join('\n');
  const scope = `${date}/${region}/s3/aws4_request`, message = `AWS4-HMAC-SHA256\n${timestamp}\n${scope}\n${hashBytes(strToU8(request))}`;
  let key = hmac(sha256, strToU8(`AWS4${secrets.secretKey}`), strToU8(date));
  for (const part of [region, 's3', 'aws4_request']) key = hmac(sha256, key, strToU8(part));
  headers.authorization = `AWS4-HMAC-SHA256 Credential=${secrets.accessKey}/${scope}, SignedHeaders=${names.join(';')}, Signature=${bytesToHex(hmac(sha256, key, strToU8(message)))}`;
  return headers;
}
export class S3Provider implements SyncProvider {
  private readonly base: URL; private readonly prefix: string; private readonly http: HttpSession;
  readonly config: S3Config;
  constructor(config: S3Config, private readonly secrets: S3Secrets, fetcher: SyncFetch, signal?: AbortSignal) {
    this.config = resolveTencentS3(config);
    validateS3(this.config, secrets);
    this.base = endpoint(this.config.endpoint, this.config.allowHttp);
    this.prefix = normalizePrefix(this.config.prefix);
    this.http = new HttpSession(fetcher, signal);
  }
  private url(key = '', query?: Record<string, string>) {
    const url = new URL(this.base.toString());
    if (!this.config.pathStyle && !this.config.bucketDomain) url.hostname = `${this.config.bucket}.${url.hostname}`;
    const base = this.base.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const path = [...base, ...(this.config.pathStyle ? [this.config.bucket] : []), ...(key ? keyParts(key) : [])];
    url.pathname = '/' + path.map(uriEncode).join('/');
    if (query) url.search = Object.entries(query).map(([name, value]) => `${uriEncode(name)}=${uriEncode(value)}`).join('&');
    return url;
  }
  private key(key: string) { return [this.prefix, keyParts(key).join('/')].filter(Boolean).join('/'); }
  private async request(key: string, method: string, bytes: Uint8Array = new Uint8Array(), extra: Record<string, string> = {}, query?: Record<string, string>) {
    const url = this.url(key, query), headers = signPayload(url, method, await payloadHash(bytes), this.config.region.trim(), this.secrets, extra, new Date());
    const operation = method === 'GET' ? query ? '列出对象' : '下载对象' : method === 'PUT' ? '上传对象' : '删除对象';
    try { return await this.http.request(url.toString(), method, headers, ['PUT', 'POST'].includes(method) ? bytes : undefined, method === 'GET' && query ? 16 * 1024 * 1024 : undefined); }
    catch (error) { throw new Error(`S3 ${operation}失败：${redactConnectionDetail(error instanceof Error ? error.message : '系统未提供错误详情', [this.secrets.accessKey, this.secrets.secretKey, this.secrets.sessionToken ?? ''])}`); }
  }
  private check(result: { status: number; bytes: Uint8Array }, allowed: number[]) {
    if (allowed.includes(result.status)) return;
    let code = '';
    try { if (result.bytes.length <= 16384) code = String(xml(result.bytes)?.Error?.Code ?? ''); } catch { /* Unstructured responses still retain HTTP status. */ }
    const hints: Record<string, string> = {
      NoSuchBucket: 'Bucket：存储桶不存在，请核对名称与 Endpoint',
      InvalidAccessKeyId: this.config.vendor === 'tencent' ? '腾讯云未识别 SecretId，请核对访问密钥' : 'Access Key ID：服务端不识别此访问密钥',
      SignatureDoesNotMatch: this.config.vendor === 'tencent' ? '签名不匹配，请核对 SecretKey、桶所在地域和设备时间' : '签名不匹配：请核对 Secret Access Key、Region 与寻址方式，并检查设备时间',
      AuthorizationHeaderMalformed: 'Region 或签名配置不正确，请核对服务商的区域设置',
      ExpiredToken: 'Session Token：临时凭据已过期，请更新整组临时凭据',
      InvalidToken: 'Session Token：临时令牌无效，请重新填写',
      RequestTimeTooSkewed: '设备时间与服务端偏差过大，请校准系统时间',
      AccessDenied: '访问被拒绝：请检查访问密钥对 Bucket 和同步目录的读写、列表、删除权限',
    };
    const hint = hints[code];
    throw new SyncHttpError(result.status, hint ? `S3：${hint}（HTTP ${result.status}）` : `S3：${new SyncHttpError(result.status).message}（HTTP ${result.status}${/^[A-Za-z][A-Za-z0-9]{0,79}$/.test(code) ? `，错误码 ${code}` : ''}）；服务端未明确指出具体字段`);
  }
  async matches(key: string, tag: string, size: number) {
    const result = await this.request(this.key(key), 'HEAD');
    return result.status === 200 && result.etag === tag && result.length === size;
  }
  async read(key: string) { const result = await this.request(this.key(key), 'GET'); this.check(result, [200]); return { bytes: result.bytes, etag: result.etag }; }
  async write(key: string, bytes: Uint8Array, condition?: WriteCondition) {
    const headers: Record<string, string> = { 'content-type': 'application/octet-stream' };
    if (this.config.vendor === 'tencent') {
      if (condition?.ifMatch) throw new Error('腾讯云原始对象不允许覆盖更新，请使用腾讯云专用同步方式');
      headers['x-cos-forbid-overwrite'] = 'true';
    } else {
      if (condition?.ifMatch) headers['if-match'] = condition.ifMatch;
      if (condition?.ifNoneMatch) headers['if-none-match'] = '*';
    }
    const result = await this.request(this.key(key), 'PUT', bytes, headers); this.check(result, [200, 201, 204]);
    return { etag: result.etag || (await this.read(key)).etag, checksum: result.checksum };
  }
  async list(prefix: string, cursor?: string) {
    const logical = keyParts(prefix).join('/'), scoped = this.key(logical);
    const cos = this.config.vendor === 'tencent';
    const query: Record<string, string> = { ...(cos ? {} : { 'list-type': '2' }), prefix: scoped, 'max-keys': '1000' };
    if (cursor) query[cos ? 'marker' : 'continuation-token'] = cursor;
    const result = await this.request('', 'GET', undefined, {}, query); this.check(result, [200]);
    const data = xml(result.bytes)?.ListBucketResult;
    if (!data) throw new Error('S3 返回了无效的对象列表');
    const root = this.prefix ? `${this.prefix}/` : '';
    const objects = array<any>(data.Contents).map(item => {
      const key = String(item.Key);
      if (!key.startsWith(root) || !key.startsWith(scoped)) throw new Error('S3 返回了同步目录以外的对象');
      return { key: key.slice(root.length), etag: String(item.ETag ?? ''), size: Number(item.Size) || 0 };
    });
    const next = data.IsTruncated === 'true' ? String((cos ? data.NextMarker : data.NextContinuationToken) || (cos ? array<any>(data.Contents).at(-1)?.Key : '') || '') : '';
    if (data.IsTruncated === 'true' && (!next || next === cursor)) throw new Error('S3 对象列表分页标记缺失或未前进，已停止同步');
    return { objects, cursor: next || undefined };
  }
  async delete(key: string, condition?: { ifMatch: string }) { const result = await this.request(this.key(key), 'DELETE', undefined, condition ? { 'if-match': condition.ifMatch } : {}); this.check(result, [200, 204, 404]); }
}
