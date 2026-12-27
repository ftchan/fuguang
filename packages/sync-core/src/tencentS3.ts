import { endpoint } from './http';
import type { S3Config } from './S3Provider';

// COS accepts a regional endpoint, without a bucket name. S3Provider adds
// the bucket to the hostname once, before computing the SigV4 signature.
// https://cloud.tencent.com/document/product/436/41284
const regionPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)+$/;
const servicePattern = /^(?:https:\/\/)?cos\.([a-z0-9-]+)\.myqcloud\.com\/?$/i;

export function tencentRegion(location: string) {
  const input = location.toLowerCase();
  const region = servicePattern.exec(input)?.[1] ?? input;
  return region.length <= 63 && regionPattern.test(region) ? region : undefined;
}

export function tencentEndpoint(region: string) {
  return `https://cos.${region}.myqcloud.com`;
}

// Resolve only standard COS hosts. Custom endpoints and saved target hashes
// remain untouched. Derive a concrete SigV4 scope when Region is automatic.
export function resolveTencentS3(config: S3Config): S3Config {
  if (config.vendor !== 'tencent' || typeof config.endpoint !== 'string') return config;
  const match = servicePattern.exec(config.endpoint);
  if (!match) return config;
  const region = tencentRegion(config.endpoint);
  if (!region) return config;
  return {
    ...config,
    endpoint: tencentEndpoint(region),
    region: /^(?:auto|automatic|default)?$/i.test(config.region) ? region : config.region,
  };
}

export function tencentBucketValid(bucket: string) {
  return bucket.length <= 63 && /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?-[0-9]+$/.test(bucket);
}

export function tencentS3Config(location: string, bucket: string, prefix: string, address = '', bucketDomain = false): S3Config {
  const region = tencentRegion(location);
  if (!region) throw new Error('请填写腾讯云地域（如 ap-guangzhou）或不带桶名的 COS 服务地址');
  if (!tencentBucketValid(bucket)) throw new Error('请填写包含数字 APPID 的完整存储桶名称，例如 notes-1250000000');
  const custom = address.trim();
  if (custom) {
    if (/\s|[?#\\]/.test(custom) || custom.startsWith('/')) throw new Error('请填写有效的 HTTPS 地址，不含空格、查询参数或片段');
    const url = endpoint(custom.includes('://') ? custom : 'https://' + custom);
    if (!bucketDomain && url.hostname.startsWith(bucket + '.'))
      throw new Error('地址已包含桶名，请选择已绑定存储桶的地址');
    return {
      vendor: 'tencent', endpoint: url.pathname === '/' ? url.origin : url.href,
      region, bucket, prefix, pathStyle: false, allowHttp: false,
      ...(bucketDomain ? { bucketDomain: true } : {}),
    };
  }
  // Preserve the existing target identity and immutable journal on all devices.
  return { vendor: 'tencent', endpoint: tencentEndpoint(region), region, bucket, prefix, pathStyle: false, allowHttp: false };
}
