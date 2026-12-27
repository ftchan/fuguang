import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest, type IncomingMessage } from 'node:http';
import { createHash, createHmac } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';
let runtime: any, temporary: string;
before(async () => {
  temporary = await mkdtemp(join(tmpdir(), 'shiye-provider-'));
  await build({ stdin: { contents: `export * from './src/sync/S3Provider'; export * from './src/sync/TencentCOSProvider'; export * from './src/sync/WebDAVProvider'; export * from './src/sync/testConnection'; export * from './src/sync/SyncProvider';`, resolveDir: process.cwd() }, bundle: true, platform: 'node', format: 'esm', outfile: join(temporary, 'runtime.mjs'), plugins: [{ name: 'uuid', setup(builder) { builder.onResolve({ filter: /^expo-crypto$/ }, () => ({ path: 'uuid', namespace: 'uuid' })); builder.onLoad({ filter: /.*/, namespace: 'uuid' }, () => ({ contents: "export { randomUUID } from 'node:crypto'" })); } }] });
  runtime = await import(pathToFileURL(join(temporary, 'runtime.mjs')).href);
});
after(async () => { await rm(temporary, { recursive: true, force: true }); });
const secrets = { accessKey: 'AKIAIOSFODNN7EXAMPLE', secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }; // Public AWS documentation example, not a real credential.
const bytes = (value: string) => new TextEncoder().encode(value);
const sha = (body: Uint8Array | string) => createHash('sha256').update(body).digest('hex');
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const encode = (value: string) => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
function verifySignature(req: IncomingMessage, body: Uint8Array) {
  const authorization = String(req.headers.authorization), scope = authorization.match(/Credential=[^/]+\/([^, ]+)/)?.[1], names = authorization.match(/SignedHeaders=([^, ]+)/)?.[1], signature = authorization.match(/Signature=([a-f0-9]+)/)?.[1];
  if (!scope || !names || !signature || sha(body) !== req.headers['x-amz-content-sha256']) return false;
  const url = new URL(req.url!, 'http://localhost');
  const query = [...url.searchParams].map(([k, v]) => [encode(k), encode(v)]).sort(([ak, av], [bk, bv]) => ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0).map(([k, v]) => `${k}=${v}`).join('&');
  const headers = names.split(';').map(name => `${name}:${String(req.headers[name]).trim().replace(/\s+/g, ' ')}\n`).join('');
  const canonical = [req.method, url.pathname, query, headers, names, sha(body)].join('\n');
  let key = Buffer.from(`AWS4${secrets.secretKey}`); for (const part of scope.split('/')) key = createHmac('sha256', key).update(part).digest();
  return signature === createHmac('sha256', key).update(`AWS4-HMAC-SHA256\n${req.headers['x-amz-date']}\n${scope}\n${sha(canonical)}`).digest('hex');
}
async function server(mode: 's3' | 'dav' | 'cos', ignoreConditions = false, faultMode?: 'wrong-content' | 'ack-without-write') {
  const files = new Map<string, Uint8Array>(), directories = new Set(['/dav/']);
  const requests: { method: string; path: string }[] = [];
  const http = createServer(async (req, res) => {
    try {
      const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(chunk); const body = Buffer.concat(chunks);
      const url = new URL(req.url!, 'http://localhost'), path = decodeURIComponent(url.pathname); requests.push({ method: req.method!, path });
      const authorized = mode !== 'dav' ? verifySignature(req, body) : req.headers.authorization === `Basic ${Buffer.from('用户:password').toString('base64')}`;
      if (!authorized) { res.writeHead(401).end(); return; }
      const etag = (value: Uint8Array) => `"${createHash('md5').update(value).digest('hex')}"`;
      if (req.method === 'MKCOL') { if (directories.has(path)) res.writeHead(405).end(); else if (!directories.has(path.replace(/[^/]+\/$/, ''))) res.writeHead(409).end(); else { directories.add(path); res.writeHead(201).end(); } return; }
      if ((mode === 's3' && url.searchParams.has('list-type')) || (mode === 'cos' && req.method === 'GET' && url.searchParams.has('prefix'))) {
        const root = mode === 'cos' ? '/s3/' : '/s3/bucket/';
        const prefix = root + (url.searchParams.get('prefix') ?? '');
        const marker = url.searchParams.get(mode === 'cos' ? 'marker' : 'continuation-token');
        const candidates = [...files.keys()].filter(key => key.startsWith(prefix) && (!marker || key.slice(root.length) > marker)).sort();
        const selected = candidates.slice(0, 1), more = candidates.length > 1;
        const next = selected.at(-1)?.slice(root.length) ?? '';
        const xml = `<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<${mode === 'cos' ? 'NextMarker' : 'NextContinuationToken'}>${escape(next)}</${mode === 'cos' ? 'NextMarker' : 'NextContinuationToken'}>` : ''}${selected.map(key => `<Contents><Key>${escape(key.slice(root.length))}</Key><ETag>${escape(etag(files.get(key)!))}</ETag><Size>${files.get(key)!.length}</Size></Contents>`).join('')}</ListBucketResult>`;
        res.writeHead(200, { 'content-type': 'application/xml' }).end(xml); return;
      }
      if (req.method === 'PROPFIND') {
        if (!directories.has(path)) { res.writeHead(404).end(); return; }
        const entry = (key: string, folder: boolean) => `<d:response><d:href>${escape(key.split('/').map(encode).join('/'))}</d:href><d:propstat><d:prop><d:resourcetype>${folder ? '<d:collection/>' : ''}</d:resourcetype><d:getetag>${folder ? '' : escape(etag(files.get(key)!))}</d:getetag><d:getcontentlength>${files.get(key)?.length ?? 0}</d:getcontentlength></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
        const direct = (key: string) => key.startsWith(path) && key !== path && !key.slice(path.length).replace(/\/$/, '').includes('/');
        res.writeHead(207, { 'content-type': 'application/xml' }).end(`<d:multistatus xmlns:d="DAV:">${entry(path, true)}${[...directories].filter(direct).map(key => entry(key, true)).join('')}${[...files.keys()].filter(direct).map(key => entry(key, false)).join('')}</d:multistatus>`); return;
      }
      const old = files.get(path);
      if (req.method === 'PUT') {
        if (mode === 'cos') {
          if (req.headers['x-cos-forbid-overwrite'] !== 'true') { res.writeHead(403).end('<Error><Code>AccessDenied</Code></Error>'); return; }
          if (faultMode === 'wrong-content') { files.set(path, bytes('unexpected-content')); res.writeHead(200, { etag: etag(body) }).end(); return; }
          if (faultMode === 'ack-without-write') { res.writeHead(200, { etag: etag(body) }).end(); return; }
          if (!ignoreConditions && old) { res.writeHead(409).end('<Error><Code>FileAlreadyExists</Code></Error>'); return; }
        }
        if (mode === 'dav' && !directories.has(path.slice(0, path.lastIndexOf('/') + 1))) { res.writeHead(409).end(); return; }
        if (!ignoreConditions && ((req.headers['if-none-match'] === '*' && old) || (req.headers['if-match'] && (!old || req.headers['if-match'] !== etag(old))))) { res.writeHead(412).end(); return; }
        files.set(path, new Uint8Array(body)); res.writeHead(200, { etag: etag(body) }).end(); return;
      }
      if (req.method === 'DELETE') { if (req.headers['if-match'] && old && req.headers['if-match'] !== etag(old)) { res.writeHead(412).end(); return; } files.delete(path); res.writeHead(204).end(); return; }
      if (!old) { res.writeHead(404).end(); return; }
      res.writeHead(200, { etag: etag(old), 'content-length': old.length }).end(old);
    } catch { res.writeHead(500).end(); }
  });
  await new Promise<void>(resolve => http.listen(0, '127.0.0.1', resolve));
  const address = http.address() as { port: number }, url = `http://127.0.0.1:${address.port}`;
  const provider = mode === 'cos' ? new runtime.TencentCOSProvider({ endpoint: `http://example.com:${address.port}/s3`, region: 'ap-guangzhou', bucket: 'bucket', prefix: 'app 目录', pathStyle: false, allowHttp: true, vendor: 'tencent' }, secrets, async (target: string, init: RequestInit) => {
    const location = new URL(target);
    return new Promise<Response>((resolve, reject) => {
      const request = httpRequest({ hostname: '127.0.0.1', port: address.port, path: location.pathname + location.search, method: init.method, headers: init.headers as Record<string, string> }, response => {
        const chunks: Buffer[] = []; response.on('data', chunk => chunks.push(chunk)); response.on('error', reject);
        response.on('end', () => resolve(new Response(response.statusCode === 204 ? null : Buffer.concat(chunks), { status: response.statusCode, headers: response.headers as Record<string, string> })));
      });
      request.on('error', reject); request.end(init.body ? Buffer.from(init.body as ArrayBuffer) : undefined);
    });
  }) : mode === 's3' ? new runtime.S3Provider({ endpoint: url + '/s3', region: 'us-east-1', bucket: 'bucket', prefix: 'app 目录', pathStyle: true, allowHttp: true }, secrets, fetch) : new runtime.WebDAVProvider({ url: url + '/dav/', prefix: 'app 目录', allowHttp: true }, { username: '用户', password: 'password' }, fetch);
  return { provider, files, requests, url, close: () => new Promise<void>(resolve => { http.closeAllConnections(); http.close(() => resolve()); }) };
}
test('S3 signatures match the public AWS GET and list reference vectors', () => {
  const now = new Date('2013-05-24T00:00:00Z');
  const get = runtime.signS3(new URL('https://examplebucket.s3.amazonaws.com/test.txt'), 'GET', new Uint8Array(), 'us-east-1', secrets, { Range: 'bytes=0-9' }, now);
  assert.ok(get.authorization.endsWith('f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41'));
  const list = runtime.signS3(new URL('https://examplebucket.s3.amazonaws.com/?prefix=J&max-keys=2'), 'GET', new Uint8Array(), 'us-east-1', secrets, {}, now);
  assert.ok(list.authorization.endsWith('34b48302e7b5fa45bde8084f4b7868a86f0a534bc59db6670ed5711ef69dc6f7'));
});
for (const mode of ['s3', 'dav'] as const) test(`${mode}: real HTTP read/write/list/conditional protection and connection-probe cleanup`, async () => {
  const service = await server(mode);
  try {
    await runtime.testConnection(service.provider); assert.equal(service.files.size, 0);
    await service.provider.write('objects/中文 & one.json', bytes('one'), { ifNoneMatch: true });
    const old = await service.provider.read('objects/中文 & one.json'); assert.equal(new TextDecoder().decode(old.bytes), 'one');
    await assert.rejects(service.provider.write('objects/中文 & one.json', bytes('bad'), { ifMatch: '"wrong"' }), (e: any) => e.status === 412);
    await service.provider.write('objects/中文 & one.json', bytes('two'), { ifMatch: old.etag });
    await service.provider.write('objects/second.json', bytes('three'), { ifNoneMatch: true });
    const listed = []; let cursor: string | undefined;
    do { const page = await service.provider.list('objects/', cursor); listed.push(...page.objects); cursor = page.cursor; } while (cursor);
    assert.deepEqual(new Set(listed.map((item: any) => item.key)), new Set(['objects/中文 & one.json', 'objects/second.json']));
    await service.provider.delete('objects/second.json'); await assert.rejects(service.provider.read('objects/second.json'), (e: any) => e.status === 404);
    assert.ok(service.requests.every(item => item.path.includes('/app 目录') || item.method === 'MKCOL' || (mode === 's3' && item.path === '/s3/bucket' && item.method === 'GET')));
  } finally { await service.close(); }
});
for (const mode of ['s3', 'dav'] as const) test(`${mode}: a server that ignores conditional writes is rejected`, async () => {
  const service = await server(mode, true);
  try { await assert.rejects(runtime.testConnection(service.provider), /不支持可靠的条件写入/); assert.equal(service.files.size, 0); }
  finally { await service.close(); }
});
test('HTTP and URL-embedded credentials require explicit validation', () => {
  assert.throws(() => new runtime.WebDAVProvider({ url: 'http://example.com/dav', prefix: 'x', allowHttp: false }, { username: 'a', password: 'b' }, fetch), /HTTPS/);
  assert.throws(() => new runtime.WebDAVProvider({ url: 'https://user:password@example.com', prefix: 'x', allowHttp: false }, { username: 'a', password: 'b' }, fetch), /不应包含/);
});

for (const pathStyle of [true, false]) test(`S3 ${pathStyle ? 'path-style' : 'virtual-hosted-style'}: all operations use matching URLs and host/path signatures`, async () => {
  const requests: { url: URL; init: RequestInit }[] = [];
  const prefix = 'app 目录', key = 'objects/中文 & one.json';
  const fetcher = async (address: string, init: RequestInit) => {
    const url = new URL(address), headers = Object.fromEntries(new Headers(init.headers));
    const body = new Uint8Array(init.body as ArrayBuffer ?? new ArrayBuffer(0));
    assert.equal(verifySignature({ method: init.method, url: url.pathname + url.search, headers } as unknown as IncomingMessage, body), true);
    requests.push({ url, init });
    if (url.searchParams.has('list-type')) return new Response(`<ListBucketResult><IsTruncated>false</IsTruncated><Contents><Key>${escape(prefix + '/' + key)}</Key><ETag>&quot;etag&quot;</ETag><Size>3</Size></Contents></ListBucketResult>`, { status: 200 });
    return new Response(init.method === 'GET' ? 'one' : null, { status: init.method === 'DELETE' ? 204 : 200, headers: { etag: '"etag"' } });
  };
  const provider = new runtime.S3Provider({ endpoint: 'https://s3.example.com:8443/gateway/', region: 'us-east-1', bucket: 'bucket', prefix, pathStyle, allowHttp: false }, secrets, fetcher);
  await provider.write(key, bytes('one'), { ifNoneMatch: true });
  await provider.read(key);
  await provider.write(key, bytes('two'), { ifMatch: '"etag"' });
  assert.equal((await provider.list('objects/')).objects[0].key, key);
  await provider.list('objects/', 'token+ /');
  await provider.delete(key, { ifMatch: '"etag"' });
  const root = '/gateway' + (pathStyle ? '/bucket' : '');
  for (const { url } of requests) {
    assert.equal(url.host, (pathStyle ? '' : 'bucket.') + 's3.example.com:8443');
    assert.equal(url.pathname, url.searchParams.has('list-type') ? root : root + '/' + [prefix, ...key.split('/')].map(encode).join('/'));
  }
  assert.equal(requests[3].url.searchParams.get('prefix'), prefix + '/objects');
  assert.equal(requests[4].url.searchParams.get('continuation-token'), 'token+ /');
  assert.equal(new Headers(requests[0].init.headers).get('if-none-match'), '*');
  assert.equal(new Headers(requests[2].init.headers).get('if-match'), '"etag"');
  assert.equal(new Headers(requests[5].init.headers).get('if-match'), '"etag"');
});

test('S3 configuration identifies every invalid field without revealing values or making requests', () => {
  const config = { endpoint: 'https://s3.example.com', region: 'us-east-1', bucket: 'bucket', prefix: 'app 目录', pathStyle: true, allowHttp: false };
  const privateSecrets = { accessKey: 'example-id', secretKey: 'private-secret', sessionToken: 'private-token' };
  for (const [field, value, label, reason] of [
    ['endpoint', 'https://s3.example.com\n', 'Endpoint', '换行符'], ['region', 'us east', 'Region', '空白字符'],
    ['bucket', 'bad bucket', 'Bucket', '空白字符'], ['prefix', 'app\nnotes', '同步目录', '换行符'],
    ['accessKey', 'example-id\t', 'Access Key ID', '不可见字符'], ['secretKey', 'private-secret\r\n', 'Secret Access Key', '换行符'],
    ['sessionToken', 'private-token ', 'Session Token', '空白字符'], ['endpoint', '', 'Endpoint', '不能为空'],
    ['region', 'x/y', 'Region', '连字符'], ['bucket', 'BAD', 'Bucket', '小写'], ['prefix', 'app/../notes', '同步目录', '路径段'],
    ['endpoint', 'https://s3.example.com/%xx', 'Endpoint', '百分号编码'], ['secretKey', '密钥', 'Secret Access Key', '无效字符'],
  ]) {
    const credential = field in privateSecrets;
    assert.throws(() => new runtime.S3Provider({ ...config, ...(!credential ? { [field]: value } : {}) }, { ...privateSecrets, ...(credential ? { [field]: value } : {}) }, () => assert.fail('invalid configuration must not send a request')), (error: any) => {
      assert.ok(error.issues[field].startsWith(label + '：')); assert.ok(error.message.includes(reason));
      assert.ok(!error.message.includes('private-secret')); assert.ok(!error.message.includes('private-token'));
      return true;
    });
  }
  assert.throws(() => new runtime.S3Provider({ ...config, region: '', bucket: '' }, { accessKey: '', secretKey: '' }, fetch), (error: any) => {
    assert.deepEqual(Object.keys(error.issues).sort(), ['accessKey', 'bucket', 'region', 'secretKey']); return true;
  });
});
for (const [code, status, hint] of [['NoSuchBucket', 404, 'Bucket'], ['InvalidAccessKeyId', 403, 'Access Key ID'], ['ExpiredToken', 403, 'Session Token'], ['SignatureDoesNotMatch', 403, 'Secret Access Key'], ['AccessDenied', 403, '权限'], ['UnknownError', 500, '未明确指出具体字段']] as const) test(`S3 reports ${code} safely and preserves HTTP status`, async () => {
  const provider = new runtime.S3Provider({ endpoint: 'https://s3.example.com', region: 'auto', bucket: 'bucket', prefix: 'app', pathStyle: true, allowHttp: false }, secrets, async () => new Response(`<Error><Code>${code}</Code><Message>private-server-message</Message></Error>`, { status }));
  await assert.rejects(provider.read('index.json'), (error: any) => {
    assert.equal(error.status, status); assert.ok(error.message.includes(hint)); assert.ok(!error.message.includes('private-server-message')); return true;
  });
});

for (const [detail, expected] of [
  ['Unable to resolve host bucket.example.com: No address associated with hostname', '域名解析失败'],
  ['java.net.ConnectException: failed to connect: ECONNREFUSED', '服务器拒绝连接'],
  ['SSLHandshakeException: Trust anchor for certification path not found', '证书不受信任'],
  ['SSLPeerUnverifiedException: Hostname bucket.example.com not verified', '证书与请求域名不匹配'],
  ['CertificateExpiredException: certificate has expired', '证书已过期'],
  ['SocketTimeoutException: connect timed out', '连接或读取超时'],
  ['read failed: ECONNRESET', '连接被服务端'],
  ['ENETUNREACH: Network is unreachable', '无法到达服务器地址'],
  ['Network request failed', '系统未提供可识别的连接原因'],
] as const) test(`S3 native connection errors explain ${expected} and retain original evidence`, async () => {
  const provider = new runtime.S3Provider({ endpoint: 'https://s3.example.com:8443', region: 'auto', bucket: 'bucket', prefix: 'app', pathStyle: false, allowHttp: false }, secrets, async () => { throw new Error('fetch failed', { cause: new Error(detail) }); });
  await assert.rejects(provider.read('index.json'), (error: any) => {
    assert.ok(error.message.includes('S3 下载对象失败')); assert.ok(error.message.includes(expected));
    assert.ok(error.message.includes(detail)); assert.ok(error.message.includes('https://bucket.s3.example.com:8443')); return true;
  });
});
test('S3 network details redact credentials and URL paths/query while retaining diagnostic codes', async () => {
  const privateSecrets = { accessKey: 'private-access-id', secretKey: 'private-secret-key', sessionToken: 'private-session-token' };
  const provider = new runtime.S3Provider({ endpoint: 'https://s3.example.com', region: 'auto', bucket: 'bucket', prefix: 'app', pathStyle: true, allowHttp: false }, privateSecrets, async () => {
    throw new Error('ECONNRESET ' + Object.values(privateSecrets).join(' ') + ' https://user:password@s3.example.com/private-path?token=hidden-value');
  });
  await assert.rejects(provider.read('index.json'), (error: any) => {
    for (const value of [...Object.values(privateSecrets), 'password', 'private-path', 'hidden-value']) assert.ok(!error.message.includes(value));
    assert.ok(error.message.includes('ECONNRESET')); return true;
  });
});
test('S3 redirects identify HTTP status and region without following another destination', async () => {
  const provider = new runtime.S3Provider({ endpoint: 'https://s3.example.com', region: 'auto', bucket: 'bucket', prefix: 'app', pathStyle: true, allowHttp: false }, secrets, async () => new Response(null, { status: 301, headers: { 'x-amz-bucket-region': 'eu-west-1' } }));
  await assert.rejects(provider.read('index.json'), /Endpoint.*HTTP 301.*Region：eu-west-1/);
});

test('COS v2: signed HTTP checks independent content-addressed records, native pagination and immutable keys', async () => {
  const service = await server('cos', true);
  try {
    await runtime.testConnection(service.provider); assert.equal(service.files.size, 0);
    const first = bytes('first'), second = bytes('second');
    const keys = [first, second].map(value => `changes/${sha(value)}.json`);
    await Promise.all([service.provider.write(keys[0], first, { ifNoneMatch: true }), service.provider.write(keys[1], second, { ifNoneMatch: true })]);
    for (let index = 0; index < 2; index++) assert.equal(new TextDecoder().decode((await service.provider.read(keys[index])).bytes), index ? 'second' : 'first');
    const page = await service.provider.list('changes/'); assert.equal(page.objects.length, 1); assert.ok(page.cursor);
    assert.equal((await service.provider.list('changes/', page.cursor)).objects.length, 1);
    await assert.rejects(service.provider.write(keys[0], second), /名称与内容哈希不一致/);
    await assert.rejects(service.provider.write('manifest.json', first), /名称与内容哈希不一致/);
    await assert.rejects(service.provider.read('manifest.json'), /不使用共享索引/);
    await assert.rejects(service.provider.delete(keys[0]), /不允许远端删除/);
  } finally { await service.close(); }
});
test('COS v2: even a service accepting both same-key concurrent PUTs is safe because both payloads are identical', async () => {
  const service = await server('cos', true);
  try {
    const content = bytes('identical immutable payload'), key = `objects/${sha(content)}.json`;
    const results = await Promise.allSettled([service.provider.write(key, content), service.provider.write(key, content)]);
    assert.equal(results.filter(result => result.status === 'fulfilled').length, 2);
    assert.equal(service.files.size, 1); assert.deepEqual((await service.provider.read(key)).bytes, content);
  } finally { await service.close(); }
});
test('COS v2 probe supports versioned/overwrite-accepting buckets without requiring same-name exclusion', async () => {
  const service = await server('cos', true);
  try { await runtime.testConnection(service.provider); assert.equal(service.files.size, 0); }
  finally { await service.close(); }
});
test('COS v2 rejects existing corrupted content and preserves old generic/COS v1 namespaces', async () => {
  const service = await server('cos', true);
  try {
    const legacy = bytes('legacy'), oldJournal = bytes('old-journal');
    service.files.set('/s3/app 目录/manifest.json', legacy); service.files.set('/s3/app 目录/cos-v1/journal/0000000000000001.json', oldJournal);
    const content = bytes('new'), key = `changes/${sha(content)}.json`;
    await service.provider.write(key, content);
    service.files.set('/s3/app 目录/cos-v2/' + key, bytes('corrupted'));
    await assert.rejects(service.provider.write(key, content), /哈希不符/);
    assert.equal(service.files.get('/s3/app 目录/manifest.json'), legacy); assert.equal(service.files.get('/s3/app 目录/cos-v1/journal/0000000000000001.json'), oldJournal);
  } finally { await service.close(); }
});
for (const fault of ['wrong-content', 'ack-without-write'] as const) test(`COS v2 probe still rejects ${fault} rather than declaring success`, async () => {
  const service = await server('cos', true, fault);
  try { await assert.rejects(runtime.testConnection(service.provider), fault === 'wrong-content' ? /哈希不符/ : /HTTP 404/); assert.equal(service.files.size, 0); }
  finally { await service.close(); }
});

test('COS 批量检查省去逐项预读，续传核对已验证版本并拒绝损坏对象', async () => {
  const service = await server('cos', true);
  try {
    const data = bytes('verified asset'), key = 'assets/' + sha(data);
    await service.provider.prepareWrites([key]);
    const receipt = await service.provider.write(key, data);
    assert.deepEqual(service.requests.filter(r => r.path.endsWith(key)).map(r => r.method), ['PUT', 'GET']);
    await service.provider.prepareWrites([key]);
    const count = service.requests.length;
    assert.equal(await service.provider.matches(key, receipt.etag, data.length), true);
    assert.equal(await service.provider.matches(key, receipt.etag, data.length + 1), false);
    assert.equal(service.requests.length, count);
    service.files.set('/s3/app 目录/cos-v2/' + key, bytes('corrupted'));
    await service.provider.prepareWrites([key]);
    assert.equal(await service.provider.matches(key, receipt.etag, data.length), false);
    await assert.rejects(service.provider.write(key, data), /哈希不符/);
  } finally { await service.close(); }
});

for (const mode of ['s3', 'dav'] as const) test(mode + ' 续传仅复用版本和长度都匹配的对象', async () => {
  const service = await server(mode);
  try {
    const data = bytes('resume'), key = 'assets/' + sha(data);
    const receipt = await service.provider.write(key, data, { ifNoneMatch:true });
    assert.equal(await service.provider.matches(key, receipt.etag, data.length), true);
    assert.equal(await service.provider.matches(key, '"stale"', data.length), false);
    await service.provider.delete(key);
    assert.equal(await service.provider.matches(key, receipt.etag, data.length), false);
  } finally { await service.close(); }
});
