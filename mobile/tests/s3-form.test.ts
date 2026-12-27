import assert from 'node:assert/strict';
import test from 'node:test';
import { buildS3Form, restoreS3Form } from '../src/sync/s3Form';
import { TencentCOSProvider } from '../src/sync/TencentCOSProvider';
import { tencentS3Config } from '@yumo/sync-core/tencentS3.ts';

const standard = tencentS3Config('ap-shanghai', 'notes-1250000000', 'shiye-v1');

test('腾讯云预设按地域生成地址，清空自定义地址恢复原同步目标', () => {
  const form = restoreS3Form(standard);
  assert.equal(form.mode, 'tencent-s3');
  assert.equal(form.config.endpoint, '');
  assert.deepEqual(buildS3Form(form.mode, { ...form.config, bucketDomain: true }), { config: standard });
  const changed = buildS3Form(form.mode, { ...form.config, region: 'ap-beijing' });
  assert.equal(changed.config.endpoint, 'https://cos.ap-beijing.myqcloud.com');
});

test('自定义地址在移动端重进后保留地址类型、路径、端口及签名地域', async () => {
  for (const bucketDomain of [false, true]) {
    const saved = JSON.parse(JSON.stringify(buildS3Form('tencent-s3', { ...standard, endpoint: 'gateway.example.com:8443/api', bucketDomain })));
    const form = restoreS3Form(saved.config, saved.tencentPreset);
    assert.equal(form.mode, 'tencent-s3');
    const next = buildS3Form(form.mode, form.config);
    assert.deepEqual(next, saved);
    const host = (bucketDomain ? '' : standard.bucket + '.') + 'gateway.example.com:8443';
    const provider = new TencentCOSProvider(next.config, { accessKey: 'test', secretKey: 'test' }, async (url, init) => {
      assert.equal(url, 'https://' + host + '/api/shiye-v1/cos-v2/changes/check');
      assert.match(new Headers(init.headers).get('authorization')!, /\/ap-shanghai\/s3\/aws4_request/);
      return new Response('ok', { headers: { etag: '"ok"' } });
    });
    await provider.read('changes/check');
  }
});

test('旧手动配置和通用 S3 原样保留，腾讯云预设拒绝 HTTP 和重复桶名', () => {
  for (const config of [
    { ...standard, endpoint: 'https://gateway.example.com' },
    { ...standard, endpoint: 'http://gateway.example.com', allowHttp: true },
    { ...standard, vendor: 'generic' as const, pathStyle: true },
  ]) {
    const form = restoreS3Form(config);
    assert.equal(form.mode, config.vendor);
    assert.deepEqual(buildS3Form(form.mode, form.config), { config });
  }
  for (const endpoint of ['http://gateway.example.com', standard.bucket + '.gateway.example.com']) {
    assert.throws(() => buildS3Form('tencent-s3', { ...standard, endpoint }));
  }
});
