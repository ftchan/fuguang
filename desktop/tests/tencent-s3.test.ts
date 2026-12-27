import test from "node:test"
import assert from "node:assert/strict"
import { tencentS3Config } from "@yumo/sync-core/tencentS3.ts"
import { S3Provider } from "@yumo/sync-core/S3Provider.ts"
import { TencentCOSProvider } from "@yumo/sync-core/TencentCOSProvider.ts"
import { testConnection } from "@yumo/sync-core/testConnection.ts"

const bucket = "notes-1250000000"
const prefix = "羽记/notes"
const config = tencentS3Config("ap-shanghai", bucket, prefix)
const credentials = { accessKey: "test-id", secretKey: "test-key" }

test("腾讯云地域、裸域名和 HTTPS 服务地址对应相同的 S3 同步目标", () => {
  assert.deepEqual(config, {
    vendor: "tencent", endpoint: "https://cos.ap-shanghai.myqcloud.com",
    bucket, prefix, region: "ap-shanghai", pathStyle: false, allowHttp: false,
  })
  for (const input of ["cos.ap-shanghai.myqcloud.com", config.endpoint + "/"]) {
    assert.deepEqual(tencentS3Config(input, bucket, prefix), config)
  }
})

test("腾讯云拒绝重复桶名、非服务域名、缺失 APPID 和不一致的签名地域", () => {
  for (const input of ["", "http://cos.ap-shanghai.myqcloud.com", config.endpoint + "/a",
    config.endpoint + ".invalid", config.endpoint + "?x=1", bucket + ".cos.ap-shanghai.myqcloud.com"]) {
    assert.throws(() => tencentS3Config(input, bucket, prefix), /地域/)
  }
  for (const name of ["notes", "notes-appid", "a.b-1250000000", "Notes-1250000000"]) {
    assert.throws(() => tencentS3Config(config.region, name, prefix), /APPID/)
  }
  assert.throws(() => new S3Provider({ ...config, region: "ap-beijing" }, credentials, fetch), /地域/)
  assert.throws(() => new S3Provider({ ...config, pathStyle: true }, credentials, fetch), /虚拟主机/)
  assert.throws(() => new S3Provider({ ...config, bucket: "wrong" }, credentials, fetch), /APPID/)
  const generic = { ...config, vendor: "generic" as const, region: "auto", bucket: "plain" }
  assert.deepEqual(new S3Provider(generic, credentials, fetch).config, generic)
})

test("腾讯云 S3 按桶域名签名，连接探针只在随机子目录读写、列举并清理", async () => {
  const files = new Map<string, Uint8Array>()
  const requests: { url: URL; method: string; headers: Headers }[] = []
  const remote = new TencentCOSProvider({ ...config, endpoint: "cos.ap-shanghai.myqcloud.com", region: "auto" },
    { ...credentials, sessionToken: "test-token" }, async (address, init) => {
      const url = new URL(address), key = decodeURIComponent(url.pathname.slice(1))
      requests.push({ url, method: init.method!, headers: new Headers(init.headers) })
      if (url.searchParams.has("prefix")) {
        const rows = [...files.keys()].map(k => `<Contents><Key>${k}</Key></Contents>`).join("")
        return new Response(`<ListBucketResult><IsTruncated>false</IsTruncated>${rows}</ListBucketResult>`)
      }
      if (init.method === "PUT") {
        files.set(key, new Uint8Array(init.body as ArrayBuffer))
        return new Response(null, { headers: { etag: '"test"' } })
      }
      if (init.method === "DELETE") {
        files.delete(key)
        return new Response(null, { status: 204 })
      }
      return files.has(key) ? new Response(files.get(key)) : new Response(null, { status: 404 })
    })
  await testConnection(remote)
  assert.equal(files.size, 0)
  assert.equal(requests.filter(r => r.method === "PUT").length, 2)
  assert.equal(requests.filter(r => r.method === "DELETE").length, 2)
  assert.ok(requests.some(r => r.url.searchParams.has("prefix")))
  for (const {url, headers} of requests) {
    assert.equal(url.origin, "https://notes-1250000000.cos.ap-shanghai.myqcloud.com")
    assert.equal(headers.get("host"), url.host)
    assert.match(headers.get("authorization")!, /^AWS4-HMAC-SHA256 Credential=test-id\/\d{8}\/ap-shanghai\/s3\/aws4_request,/)
    assert.equal(headers.get("x-amz-security-token"), "test-token")
    const path = url.searchParams.get("prefix") ?? decodeURIComponent(url.pathname.slice(1))
    assert.match(path, /^羽记\/notes\/probes\/[a-f0-9-]+\/cos-v2\/changes/)
  }
})

test("腾讯云自定义地址区分服务域名和桶域名，保存后仍按实际主机签名", async () => {
  for (const [address, bound, host] of [
    ["gateway.example.com:8443/api", false, bucket + ".gateway.example.com:8443"],
    ["https://notes.example.com:8443/api", true, "notes.example.com:8443"],
    ["https://" + bucket + ".cos.ap-shanghai.myqcloud.com", true, bucket + ".cos.ap-shanghai.myqcloud.com"],
  ] as const) {
    const saved = JSON.parse(JSON.stringify(tencentS3Config(config.region, bucket, prefix, address, bound)))
    let calls = 0
    const remote = new TencentCOSProvider(saved, credentials, async (input, init) => {
      const url = new URL(input), headers = new Headers(init.headers)
      assert.equal(url.origin, "https://" + host)
      assert.equal(headers.get("host"), host)
      assert.match(headers.get("authorization")!, /\/ap-shanghai\/s3\/aws4_request/)
      assert.equal(decodeURIComponent(url.pathname), (address.endsWith("/api") ? "/api" : "") + "/" + prefix + "/cos-v2/changes/test")
      calls++
      return new Response("ok", { headers: { etag: '"ok"' } })
    })
    await remote.read("changes/test")
    assert.equal(calls, 1)
  }
  assert.deepEqual(tencentS3Config(config.region, bucket, prefix, "", true), config)
})

test("自定义地址拒绝明文、凭据、重复桶名和不匹配的 COS 地址", () => {
  const provider = (address: string, bound = false) =>
    new S3Provider(tencentS3Config(config.region, bucket, prefix, address, bound), credentials, fetch)
  for (const address of ["http://example.com", "https://a:b@example.com", "example.com?q=1", "example.com#abc",
    bucket + ".example.com", "cos.ap-beijing.myqcloud.com"]) assert.throws(() => provider(address))
  assert.throws(() => provider(config.endpoint, true), /桶名/)
  assert.throws(() => provider("other-123.cos.ap-shanghai.myqcloud.com", true), /桶名/)
})
