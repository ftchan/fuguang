import { tencentBucketValid, tencentRegion } from './tencentS3';
import { endpoint, normalizePrefix } from './http';
import type { S3Config, S3Secrets } from './S3Provider';
export class S3ConfigurationError extends Error {
  constructor(readonly issues: Record<string, string>) { super(Object.values(issues).join('；')); this.name = 'S3ConfigurationError'; }
}
export function validateS3(config: S3Config, secrets: S3Secrets) {
  const issues: Record<string, string> = {};
  const fields = { endpoint: ['Endpoint', config.endpoint], region: ['Region', config.region], bucket: ['Bucket', config.bucket], prefix: ['同步目录', config.prefix], accessKey: [config.vendor === 'tencent' ? 'SecretId' : 'Access Key ID', secrets.accessKey], secretKey: [config.vendor === 'tencent' ? 'SecretKey' : 'Secret Access Key', secrets.secretKey], sessionToken: ['Session Token', secrets.sessionToken ?? ''] };
  for (const [key, [label, value]] of Object.entries(fields)) {
    if (typeof value !== 'string') { issues[key] = `${label}：请填写有效文字`; continue; }
    if (/\r|\n|\u2028|\u2029/.test(value)) issues[key] = `${label}：含有换行符，请删除换行后重试`;
    else if (/[\x00-\x1f\x7f\u200b-\u200f\u2060\ufeff]/.test(value)) issues[key] = `${label}：含有制表符或不可见字符，请删除后重试`;
    else if (key !== 'prefix' && /\s/.test(value)) issues[key] = `${label}：含有空白字符，请删除空格后重试`;
    else if (!value && !['prefix', 'sessionToken'].includes(key)) issues[key] = `${label}：不能为空`;
    else if (['accessKey', 'secretKey', 'sessionToken'].includes(key) && /[^\x21-\x7e]/.test(value)) issues[key] = `${label}：含有无效字符，请重新复制服务商提供的凭据`;
  }
  if (config.vendor !== undefined && !['generic', 'tencent'].includes(config.vendor)) issues.vendor = 'S3 类型：请选择通用型或腾讯云';
  if (config.vendor === 'tencent' && config.pathStyle) issues.pathStyle = '腾讯云：请使用 Virtual-hosted-style（虚拟主机式）';
  if (config.bucketDomain && (config.vendor !== 'tencent' || config.allowHttp))
    issues.endpoint = '绑定存储桶的域名仅支持腾讯云 HTTPS 地址';
  let base: URL | undefined;
  if (!issues.endpoint) try {
    base = endpoint(config.endpoint, config.allowHttp);
    base.pathname.split('/').forEach(decodeURIComponent);
    if (!config.pathStyle && (/^\d+\.\d+\.\d+\.\d+$/.test(base.hostname) || base.hostname.includes(':'))) issues.endpoint = 'Endpoint：IP 地址请使用 Path-style；Virtual-hosted-style 需要服务域名';
  } catch (error) { issues.endpoint = `Endpoint：${error instanceof URIError ? '路径含有无效的百分号编码' : error instanceof Error ? error.message : '地址无效'}`; }
  if (!issues.region && !/^[a-zA-Z0-9-]+$/.test(config.region)) issues.region = 'Region：仅支持字母、数字和连字符，请填写服务商提供的区域';
  if (!issues.bucket && !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(config.bucket)) issues.bucket = 'Bucket：需为3–63位小写字母、数字、点或连字符，首尾需为字母或数字';
  if (config.vendor === 'tencent' && base && base.hostname.endsWith('.myqcloud.com')) {
    const host = base.hostname;
    const prefix = config.bucket + '.';
    const service = config.bucketDomain && host.startsWith(prefix) ? host.slice(prefix.length) : host;
    const region = tencentRegion(service);
    if (config.bucketDomain && region && service === host)
      issues.endpoint = '此地址未包含桶名，请选择服务地址';
    if (service.includes('.cos.') || (region && base.pathname !== '/'))
      issues.endpoint = '请使用不带桶名和路径的 COS 服务地址，例如 https://cos.ap-guangzhou.myqcloud.com';
    if (region && !issues.region && region !== config.region)
      issues.region = '签名地域与腾讯云服务地址不一致，请核对存储桶所在地域';
    if (region && !issues.bucket && !tencentBucketValid(config.bucket))
      issues.bucket = '请填写包含数字 APPID 的完整存储桶名称，例如 notes-1250000000';
  }
  if (!issues.prefix) try { normalizePrefix(config.prefix); } catch { issues.prefix = '同步目录：不能包含反斜杠、控制字符或 . / .. 路径段'; }
  if (Object.keys(issues).length) throw new S3ConfigurationError(issues);
}
