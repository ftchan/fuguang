// Local protocol fixture for Android QA. Binds loopback only; never use as a public service.
import { createServer } from 'node:http';
import { createHash, createHmac } from 'node:crypto';
const port = Number(process.env.SHIYE_TEST_PORT ?? 18876);
const files = new Map(), directories = new Set(['/dav/']);
const stats = { s3Requests: 0, davRequests: 0, rejectedSignatures: 0, conditionsRejected: 0 };
const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
const escape = value => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const etag = bytes => `"${createHash('md5').update(bytes).digest('hex')}"`;
function signature(req, body) {
  const auth = String(req.headers.authorization), scope = auth.match(/Credential=test-access-key\/([^, ]+)/)?.[1], names = auth.match(/SignedHeaders=([^, ]+)/)?.[1], supplied = auth.match(/Signature=([a-f0-9]+)/)?.[1];
  if (!scope || !names || !supplied || sha(body) !== req.headers['x-amz-content-sha256']) return false;
  const url = new URL(req.url, 'http://localhost');
  const query = [...url.searchParams].map(([k, v]) => [encode(k), encode(v)]).sort(([ak, av], [bk, bv]) => ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0).map(([k, v]) => `${k}=${v}`).join('&');
  const headers = names.split(';').map(name => `${name}:${String(req.headers[name]).trim().replace(/\s+/g, ' ')}\n`).join('');
  const canonical = [req.method, url.pathname, query, headers, names, sha(body)].join('\n');
  let key = Buffer.from('AWS4test-secret-key'); for (const part of scope.split('/')) key = createHmac('sha256', key).update(part).digest();
  return supplied === createHmac('sha256', key).update(`AWS4-HMAC-SHA256\n${req.headers['x-amz-date']}\n${scope}\n${sha(canonical)}`).digest('hex');
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost'), path = decodeURIComponent(url.pathname);
    if (path === '/__status') { res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ...stats, objects: [...files].map(([key, value]) => ({ key, size: value.length })), manifests: [...files].filter(([key]) => key.endsWith('/manifest.json')).map(([key, value]) => ({ key, data: JSON.parse(value.toString()) })) })); return; }
    const buffers = []; for await (const part of req) buffers.push(part); const body = Buffer.concat(buffers);
    const s3 = path.startsWith('/s3/'); stats[s3 ? 's3Requests' : 'davRequests']++;
    if (s3 ? !signature(req, body) : req.headers.authorization !== `Basic ${Buffer.from('test-user:test-pass').toString('base64')}`) { stats.rejectedSignatures++; res.writeHead(401).end(); return; }
    if (req.method === 'MKCOL') {
      if (directories.has(path)) res.writeHead(405).end(); else if (!directories.has(path.replace(/[^/]+\/$/, ''))) res.writeHead(409).end(); else { directories.add(path); res.writeHead(201).end(); } return;
    }
    if (req.method === 'PROPFIND') {
      if (!directories.has(path)) { res.writeHead(404).end(); return; }
      const entry = (key, folder) => `<d:response><d:href>${escape(key.split('/').map(encode).join('/'))}</d:href><d:propstat><d:prop><d:resourcetype>${folder ? '<d:collection/>' : ''}</d:resourcetype><d:getetag>${folder ? '' : escape(etag(files.get(key)))}</d:getetag><d:getcontentlength>${files.get(key)?.length ?? 0}</d:getcontentlength></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response>`;
      const direct = key => key.startsWith(path) && key !== path && !key.slice(path.length).replace(/\/$/, '').includes('/');
      res.writeHead(207, { 'content-type': 'application/xml' }).end(`<d:multistatus xmlns:d="DAV:">${entry(path, true)}${[...directories].filter(direct).map(key => entry(key, true)).join('')}${[...files.keys()].filter(direct).map(key => entry(key, false)).join('')}</d:multistatus>`); return;
    }
    if (s3 && url.searchParams.has('list-type')) {
      const prefix = '/s3/bucket/' + (url.searchParams.get('prefix') ?? '');
      res.writeHead(200, { 'content-type': 'application/xml' }).end(`<ListBucketResult><IsTruncated>false</IsTruncated>${[...files].filter(([key]) => key.startsWith(prefix)).map(([key, value]) => `<Contents><Key>${escape(key.slice('/s3/bucket/'.length))}</Key><ETag>${escape(etag(value))}</ETag><Size>${value.length}</Size></Contents>`).join('')}</ListBucketResult>`); return;
    }
    const old = files.get(path);
    if (req.method === 'PUT') {
      if (!s3 && !directories.has(path.slice(0, path.lastIndexOf('/') + 1))) { res.writeHead(409).end(); return; }
      if ((req.headers['if-none-match'] === '*' && old) || (req.headers['if-match'] && (!old || req.headers['if-match'] !== etag(old)))) { stats.conditionsRejected++; res.writeHead(412).end(); return; }
      files.set(path, body); res.writeHead(200, { etag: etag(body) }).end(); return;
    }
    if (req.method === 'DELETE') { files.delete(path); res.writeHead(204).end(); return; }
    if (!old) { res.writeHead(404).end(); return; }
    res.writeHead(200, { etag: etag(old), 'content-length': old.length }).end(old);
  } catch { res.writeHead(500).end(); }
});
server.listen(port, '127.0.0.1', () => process.stdout.write(`Local sync fixture ready on 127.0.0.1:${port}\n`));
