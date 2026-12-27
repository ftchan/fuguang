import { tencentEndpoint, tencentRegion, tencentS3Config } from '@yumo/sync-core/tencentS3.ts';
import type { S3Config } from './S3Provider';

export type S3Mode = 'generic' | 'tencent-s3' | 'tencent';

export function restoreS3Form(config: S3Config, tencentPreset = false): { mode: S3Mode; config: S3Config } {
  if (config.vendor !== 'tencent') return { mode: 'generic', config };
  const standard = !config.allowHttp && !config.pathStyle && !config.bucketDomain &&
    tencentRegion(config.region) === config.region && config.endpoint === tencentEndpoint(config.region);
  if (standard) return { mode: 'tencent-s3', config: { ...config, endpoint: '' } };
  return { mode: tencentPreset || config.bucketDomain ? 'tencent-s3' : 'tencent', config };
}

export function buildS3Form(mode: S3Mode, config: S3Config) {
  if (mode !== 'tencent-s3') return { config };
  return {
    ...(config.endpoint.trim() ? { tencentPreset: true } : {}),
    config: tencentS3Config(config.region, config.bucket, config.prefix, config.endpoint, config.bucketDomain),
  };
}
