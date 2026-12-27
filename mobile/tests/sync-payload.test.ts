import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { configurePayloadDigest, hashBytes, payloadHash } from '@yumo/sync-core/payloadHash.ts';
import { TencentCOSProvider } from '@yumo/sync-core/TencentCOSProvider.ts';

const nativeDigest = async (bytes: Uint8Array) =>
  Uint8Array.from(createHash('sha256').update(bytes).digest()).buffer;

test('大附件校验让出事件循环，原生摘要与现有协议一致且仅覆盖所选字节', async t => {
  let calls = 0;
  configurePayloadDigest(bytes => { calls++; return nativeDigest(bytes); });
  t.after(() => configurePayloadDigest(undefined));
  const bytes = new Uint8Array(1024 * 1024 + 2).fill(43).subarray(1, -1);
  assert.equal(await payloadHash(bytes.subarray(0, 20)), hashBytes(bytes.subarray(0, 20)));
  assert.equal(calls, 0);
  let interactive = false;
  setTimeout(() => { interactive = true; }, 0);
  const expected = hashBytes(bytes);
  const results = await Promise.all(Array.from({ length: 4 }, () => payloadHash(bytes)));
  assert.ok(interactive);
  assert.equal(calls, 4);
  assert.ok(results.every(hash => hash === expected));
  configurePayloadDigest(async () => new ArrayBuffer(0));
  await assert.rejects(payloadHash(bytes), /校验失败/);
});

test('移动端 COS 上传签名和回读仍校验完整附件，拒绝被替换的内容', async t => {
  const bytes = new Uint8Array(65536).fill(173);
  const hash = hashBytes(bytes);
  let calls = 0, uploaded = false, corrupt = false;
  configurePayloadDigest(data => { calls++; return nativeDigest(data); });
  t.after(() => configurePayloadDigest(undefined));
  const provider = new TencentCOSProvider({
    endpoint: 'https://example.org', region: 'ap-guangzhou', bucket: 'bucket',
    prefix: 'test', pathStyle: false, vendor: 'tencent',
  }, { accessKey: 'test', secretKey: 'mock' }, async (_, init) => {
    if (init.method === 'PUT') {
      assert.equal(new Headers(init.headers).get('x-amz-content-sha256'), hash);
      uploaded = true;
      return new Response(null, { status: 200 });
    }
    if (!uploaded) return new Response(null, { status: 404 });
    return new Response(corrupt ? new Uint8Array(bytes.length) : bytes);
  });
  await provider.write('assets/' + hash, bytes);
  assert.ok(uploaded);
  assert.equal(calls, 3);
  corrupt = true;
  await assert.rejects(provider.write('assets/' + hash, bytes), /哈希不符/);
});
