import { test, before, after } from "node:test"
import assert from "node:assert/strict"
import { build } from "esbuild"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { createHash } from "node:crypto"
let r: any, temp: string, mobileDb: any, mobileRepo: any
before(async () => {
  temp = await mkdtemp(join(tmpdir(), "yumo-interop-"))
  await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
 export * from './desktop/tests/support/native';
 export * as mobile from './mobile/tests/support/native-files';
 export * from './desktop/src/services/attachments';
 export {exportLibraries} from "./packages/sync-core/src/libraryExport";
 export {shareLibraries} from "./mobile/src/storage/libraryExport";
 export {shareAttachment,emptyTrashWithAttachments} from './mobile/src/storage/attachments';
 export {WebDAVProvider} from './packages/sync-core/src/WebDAVProvider';
 export {S3Provider} from './packages/sync-core/src/S3Provider';
 export {downloadAsset} from './packages/sync-core/src/attachments';
 export {repo,initialize} from './desktop/src/services/data';
 export {autoSync, saveSync, loadSync, clearSyncCredentials} from './desktop/src/services/sync';
 export {autoSyncIfEnabled} from './mobile/src/sync/SyncService';
 export {db,files,secrets} from './desktop/src/platform/native';
 export {backupBytes,restoreBackup} from './desktop/src/services/backup';
 export {BackupService} from './mobile/src/storage/BackupService';
 export {SQLiteSyncStore as MobileSyncStore} from './mobile/src/sync/SQLiteSyncStore';
 export {SQLiteSyncStore as DesktopSyncStore} from './packages/sync-core/src/SQLiteSyncStore';
 export {SyncEngine} from './packages/sync-core/src/SyncEngine';
 export {SyncHttpError} from './packages/sync-core/src/SyncProvider';
 export {DocumentRepository} from './packages/core/src/storage/DocumentRepository';
 export {initializeDatabase} from './packages/core/src/storage/database';
 `,
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: join(temp, "runtime.mjs"),
    plugins: [
      {
        name: "platform-boundaries",
        setup(b) {
          b.onResolve(
            { filter: /^@tauri-apps\/(api\/core|plugin-dialog)$/ },
            () => ({ path: resolve("desktop/tests/support/native.ts") }),
          )
          b.onResolve(
            {
              filter:
                /^expo\/fetch$|^expo-(file-system|crypto|image-manipulator|sharing|document-picker|print|sqlite|secure-store)$/,
            },
            () => ({ path: resolve("mobile/tests/support/native-files.ts") }),
          )
        },
      },
    ],
  })
  r = await import(pathToFileURL(join(temp, "runtime.mjs")).href)
  await r.initialize()
  mobileDb = r.mobile.makeSQLite()
  await r.initializeDatabase(mobileDb)
  mobileRepo = new r.DocumentRepository(mobileDb)
})
after(async () => {
  await mobileDb?.closeAsync()
  await r?.disposeDesktop()
  if (temp) await rm(temp, { recursive: true, force: true })
})
const rich = (text: string) => ({
  type: "richtext",
  schemaVersion: 1,
  payload: {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  },
})
class Cloud {
  objects = new Map<string, { bytes: Uint8Array ; etag: string }>()
  revision = 0
  async read(key: string) {
    const v = this.objects.get(key)
    if (!v) throw new r.SyncHttpError(404)
    return { ...v, bytes: v.bytes.slice() }
  }
  async write(
    key: string,
    bytes: Uint8Array,
    c?: { ifMatch?: string ; ifNoneMatch?: boolean },
  ) {
    const old = this.objects.get(key)
    if ((c?.ifNoneMatch && old) || (c?.ifMatch && old?.etag !== c.ifMatch))
      throw new r.SyncHttpError(412)
    const etag = `"${++this.revision}"`
    this.objects.set(key, { bytes: bytes.slice(), etag })
    return { etag }
  }
  async list() {
    return {
      objects: [...this.objects].map(([key, v]) => ({
        key,
        etag: v.etag,
        size: v.bytes.length,
      })),
    }
  }
  async delete(key: string) {
    this.objects.delete(key)
  }
}
test("desktop and mobile adapters exchange hierarchy, drafts, images, conflicts and deletes", async () => {
  const cloud = new Cloud(),
    left = new r.DesktopSyncStore(r.repo, "interop", r.files),
    right = new r.MobileSyncStore(mobileRepo, "interop")
  const syncLeft = () => new r.SyncEngine(cloud, left).run(),
    syncRight = () => new r.SyncEngine(cloud, right).run()
  const lib = await r.repo.putLibrary("跨端验收"),
    group = await r.repo.createGroup(lib, "章节")
  const bytes = new Uint8Array([0, 255, 128, 13]),
    hash = createHash("sha256").update(bytes).digest("hex")
  await r.files.writeAtomic(`assets/${hash}`, bytes)
  await r.db.runAsync(
    "INSERT INTO assets VALUES(?,?,?,?,?,NULL,NULL,?)",
    "image-1",
    hash,
    "image/png",
    bytes.length,
    `assets/${hash}`,
    Date.now(),
  )
  const body = rich("桌面正文") as any
  body.payload.content.push({ type: "image", attrs: { assetId: "image-1" } })
  const id = await r.repo.create("note", lib, "桌面笔记", body)
  await r.repo.moveDocument(id, lib, group)
  await r.repo.publish(id, 1)
  await syncLeft()
  await syncRight()
  assert.equal((await mobileRepo.get(id)).title, "桌面笔记")
  assert.equal(
    (await mobileRepo.directory(lib)).find((e: any) => e.documentId === id)
      .parentId,
    group,
  )
  assert.deepEqual(
    r.mobile.files.get(`file:///documents/assets/${hash}`),
    bytes,
  )
  await r.repo.save(id, 1, "桌面修改", rich("桌面并发修改"))
  await mobileRepo.save(id, 1, "手机修改", rich("手机并发修改"))
  await syncLeft()
  await syncRight()
  await syncLeft()
  assert.equal((await r.repo.list({ libraryId: lib })).length, 2)
  assert.equal((await mobileRepo.list({ libraryId: lib })).length, 2)
  const memo = await mobileRepo.create(
    "memo",
    "inbox",
    "手机小记",
    rich("手机新增"),
  )
  await syncRight()
  await syncLeft()
  assert.equal((await r.repo.get(memo)).presentation, "memo")
  for (const repo of [r.repo, mobileRepo]) {
    assert.equal((await repo.get(memo)).knowledgeBaseId, null)
    assert.equal(await repo.db.getFirstAsync("SELECT id FROM directory_entries WHERE document_id=?", memo), null)
  }
  await r.repo.trashDocument(memo)
  await syncLeft()
  await syncRight()
  assert.ok((await mobileRepo.get(memo)).deletedAt)
  assert.equal((await syncLeft()).uploaded, 0)
})
test("complete backups restore both ways and preserve live data when attachment validation fails", async () => {
  const memo = await r.repo.create("memo", null, "独立小记", rich("恢复小记"))
  const archive = await r.backupBytes()
  r.mobile.files.set("file:///interop.zip", archive)
  await new r.BackupService(mobileRepo).restore(
    new r.mobile.File("file:///interop.zip"),
  )
  assert.equal(
    (await mobileRepo.libraries()).length,
    (await r.repo.libraries()).length,
  )
  assert.equal((await mobileRepo.get(memo)).knowledgeBaseId, null)
  const id = await mobileRepo.create(
    "note",
    "inbox",
    "手机备份新增",
    rich("恢复验证"),
  )
  const file = await new r.BackupService(mobileRepo).create()
  r.desktopFiles.set("/fixture.zip", r.mobile.files.get(file.uri))
  r.pick.path = "/fixture.zip"
  assert.equal(await r.restoreBackup(), true)
  assert.equal((await r.repo.get(memo)).knowledgeBaseId, null)
  assert.equal(await r.db.getFirstAsync("SELECT id FROM directory_entries WHERE document_id=?", memo), null)
  assert.equal((await r.repo.get(id)).title, "手机备份新增")
  const { unzipSync, zipSync } = await import("fflate")
  const entries = unzipSync(r.desktopFiles.get("/fixture.zip"))
  const path = Object.keys(entries).find((s) => s.startsWith("assets/"))!
  entries[path] = new Uint8Array([9])
  r.desktopFiles.set("/fixture.zip", zipSync(entries))
  await assert.rejects(r.restoreBackup(), /附件校验失败/)
  assert.equal((await r.repo.get(id)).title, "手机备份新增")
  assert.deepEqual(await r.db.getAllAsync("PRAGMA foreign_key_check"), [])
})
test("旧同步小记与冲突副本都解除归属，缺少目录的笔记仍拒绝导入", async () => {
  const id = await r.repo.create("memo", null, "云端小记", rich("离线记录"))
  const store = new r.DesktopSyncStore(r.repo, "legacy-memo", {})
  const key = "document/" + id
  const item = (await store.scan()).get(key)
  assert.equal(item.value.directory, null)
  const copy = store.fork(item)
  assert.equal(copy.value.directory, null)
  assert.equal(copy.value.document.knowledge_base_id, null)
  const legacy = structuredClone(item)
  legacy.value.document.knowledge_base_id = "deleted-library"
  legacy.value.directory = {
    id: "old-row", document_id: id, knowledge_base_id: "deleted-library",
    parent_id: "old-group", position: 10, name: "",
  }
  const entities = new Map([[key, legacy]])
  store.normalize(entities)
  assert.equal(entities.size, 1)
  assert.equal(entities.get(key).hash, item.hash)
  const invalid = structuredClone(item)
  invalid.value.document.presentation = "note"
  assert.throws(() => store.normalize(new Map([[key, invalid]])), /远端记录/)
})

test("exclusive desktop transaction queues concurrent writes and rolls back a failed unit", async () => {
  await r.db.execAsync("CREATE TABLE interop_atomic(value TEXT)")
  let entered: () => void
  const gate = new Promise<void>((resolve) => (entered = resolve))
  let release: () => void
  const wait = new Promise<void>((resolve) => (release = resolve))
  const tx = r.db.withExclusiveTransactionAsync(async (db: any) => {
    await db.runAsync("INSERT INTO interop_atomic VALUES(?)", "rollback")
    entered()
    await wait
    throw new Error("deliberate failure")
  })
  await gate
  const outside = r.db.runAsync("INSERT INTO interop_atomic VALUES(?)", "keep")
  release()
  await assert.rejects(tx, /deliberate failure/)
  await outside
  assert.deepEqual(await r.db.getAllAsync("SELECT * FROM interop_atomic"), [
    { value: "keep" },
  ])
})

test('分块附件在 WebDAV 与 S3 上重试、按需拉取，离线恢复和最后引用回收',async()=>{
 const raw=Buffer.from('离线附件')
 const part=Buffer.concat([Buffer.from('YUMO1\0'),raw])
 const sha=(x:Buffer)=>createHash('sha256').update(x).digest('hex')
 const key=sha(part),path='assets/'+key,file={parts:[key],size:raw.length,hash:sha(raw)}
 const doc={type:'richtext',schemaVersion:1,payload:{type:'doc',content:[{type:'yuCard',attrs:{kind:'file',label:'样本',file}}]}}
 await r.files.writeAtomic(path,part)
 await r.registerFile(r.db,file)
 await r.registerFile(r.db,file)
 const id=await r.repo.create('note','inbox','测试附件',doc)
 const second=await r.repo.create('note','inbox','共享附件',doc)
 for(const kind of ['webdav','s3']){
   const objects=new Map<string,ArrayBuffer>()
   let puts=0,gets=0
   const fetcher=async(url:string,init:RequestInit)=>{
     const name=new URL(url).pathname
     const headers={etag:'"ok"'}
     if(init.method==='MKCOL')return new Response(null,{status:201})
     if(init.method==='PUT'){
       if(name.endsWith(path)&&++puts===1)return new Response(null,{status:503})
       objects.set(name,init.body as ArrayBuffer)
       return new Response(null,{headers,status:201})
     }
     if(name.endsWith(path)&&++gets===1)return new Response('损坏的分块',{headers})
     return objects.has(name)?new Response(objects.get(name),{headers}):new Response(null,{status:404})
   }
   const remote=kind==='webdav'?new r.WebDAVProvider({url:'https://dav.example.org/',prefix:'sync',allowHttp:false},{username:'user',password:'fake'},fetcher):
   new r.S3Provider({endpoint:'https://s3.example.org',region:'us-east-1',bucket:'example',prefix:'sync',pathStyle:true,allowHttp:false},{accessKey:'example',secretKey:'fake'},fetcher)
   const left=new r.DesktopSyncStore(r.repo,kind,r.files,()=>false,undefined,true)
   const db=r.mobile.makeSQLite()
   try{
     await r.initializeDatabase(db)
     const right=new r.DesktopSyncStore(new r.DocumentRepository(db),kind,{read:async()=>null,writeAtomic:async()=>{}},()=>false,undefined,true)
     await new r.SyncEngine(remote,left).run()
     await new r.SyncEngine(remote,right).run()
     assert.equal(gets,0)
     assert.equal(puts,2)
     assert.equal((await db.getAllAsync('SELECT * FROM assets WHERE hash=?',key)).length,1)
     r.desktopFiles.delete(path)
     await assert.rejects(r.backupBytes(false),/附件缺失/)
     const read=()=>r.readPart(key,part.length,async()=>({remote,base:{['asset/'+key]:'synced'}}))
     await Promise.all([read(),read()])
     assert.equal(gets,2)
     assert.deepEqual(Buffer.from(await r.attachmentBytes(file,()=>{})),raw)
     assert.equal(gets,2)
     await assert.rejects(r.attachmentBytes({...file,hash:'0'.repeat(64)},()=>{}),/完整文件校验失败/)
   }finally{await db.closeAsync()}
 }
 const mobileFile=new r.mobile.File('file:///parts.zip')
 r.mobile.files.set(mobileFile.uri,await r.backupBytes(false))
 await new r.BackupService(mobileRepo).restore(mobileFile)
 await r.shareAttachment(mobileRepo,{file,label:'../样本.bin'})
 assert.ok(r.mobile.shares.at(-1).endsWith('_样本.bin'))
 assert.ok(!r.mobile.files.has(r.mobile.shares.at(-1)))
 await mobileRepo.trashDocument(id)
 await mobileRepo.trashDocument(second)
 assert.ok(await r.emptyTrashWithAttachments(mobileRepo,[id,second],[]))
 assert.ok(!new r.mobile.File(r.mobile.Paths.document,path).exists)
 r.pick.path='/parts.zip'
 r.desktopFiles.set('/parts.zip',await r.backupBytes(false))
 for(const current of [id,second]){
   await r.repo.trashDocument(current)
   const used=await r.referencedParts(r.db)
   await r.repo.permanentlyDelete(current)
   await r.reclaimRemovedParts(used)
   assert.equal(r.desktopFiles.has(path),current===id)
 }
 assert.equal(await r.restoreBackup(),true)
 assert.deepEqual(Buffer.from(await r.attachmentBytes(file,()=>{})),raw)
})

test("按库和全部导出可独立解压，保留层级、空组、重名、内部引用、图片和拼接后的附件", async () => {
  const { unzipSync, strFromU8 } = await import("fflate")
  const db = r.mobile.makeSQLite()
  try {
    await r.initializeDatabase(db)
    const repo = new r.DocumentRepository(db)
    const lib = await repo.putLibrary("资料"),
      other = await repo.putLibrary("资料")
    const outer = await repo.createGroup(lib, "第 1 组"),
      inner = await repo.createGroup(lib, "嵌套", outer)
    await repo.createGroup(lib, "空组")
    const target = await repo.create("note", other, "目标", rich("跨库"))
    await repo.create("memo", null, "独立小记", rich("小记内容"))
    await repo.trashDocument(await repo.create("note", lib, "回收站", rich("已删除")))
    const raw = Buffer.alloc(1048579, 0x1a)
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex")
    const parts = [raw.subarray(0, 1048576), raw.subarray(1048576)].map((part) =>
      Buffer.concat([Buffer.from("YUMO1\0"), part]),
    )
    const file = { hash: sha(raw), parts: parts.map(sha), size: raw.length }
    await r.registerFile(db, file)
    const image = Buffer.from("image")
    await db.runAsync(
      "INSERT INTO assets VALUES(?,?,?,?,?,NULL,NULL,?)",
      "cover",
      sha(image),
      "image/png",
      image.length,
      "assets/" + sha(image),
      Date.now(),
    )
    const body = rich("当前版本") as any
    body.payload.content.push(
      { type: "image", attrs: { assetId: "cover" } },
      { type: "yuCard", attrs: { kind: "file", file, label: "测试 (#1).bin" } },
      { type: "documentLink", attrs: { documentId: target, alias: "跳转" } },
    )
    for (let i = 0; i < 2; i++)
      await repo.moveDocument(await repo.create("note", lib, "同名", body), lib, inner)
    const pack = async (ids: string[] | null, format: string, broken = false) => {
      const chunks: Uint8Array[] = []
      const result = await r.exportLibraries(repo, ids, format, {
        write: async (b: Uint8Array) => chunks.push(b),
        progress: () => {},
        image: async () => image,
        part: async (key: string) => (broken ? Buffer.from("bad") : parts[file.parts.indexOf(key)]),
      })
      return { result, zip: unzipSync(new Uint8Array(Buffer.concat(chunks))) }
    }
    const { result, zip } = await pack([lib], "md")
    assert.equal(result.count, 2)
    assert.equal(result.resources, 2)
    const base = "资料/第 1 组/嵌套/"
    assert.ok(zip["资料/空组/"])
    assert.ok(zip[base + "同名 (2).md"])
    const text = decodeURIComponent(strFromU8(zip[base + "同名.md"]))
    assert.match(text, /\.\.\/\.\.\/资源\/附件\/测试 \(#1\)\.bin/)
    assert.deepEqual(Buffer.from(zip["资料/资源/附件/测试 (#1).bin"]), raw)
    assert.deepEqual(Buffer.from(zip[Object.keys(zip).find((key) => key.endsWith(".png"))!]), image)
    assert.ok(!Object.keys(zip).some((key) => /目标|小记|回收站/.test(key)))
    const all = await pack(null, "html")
    assert.equal(all.result.count, 3)
    const html = strFromU8(all.zip[Object.keys(all.zip).find((k) => k.endsWith("/同名.html"))!]).replace(
      /(?:%[a-f0-9]{2})+/gi,
      decodeURIComponent,
    )
    assert.match(html, /src="\.\.\/\.\.\/资源\/图片\//)
    assert.match(html, /href="\.\.\/\.\.\/资源\/附件\//)
    assert.match(html, /href="\.\.\/\.\.\/\.\.\/资料( \(2\))?\/目标.html"/)
    assert.ok(all.zip["收件箱/"])
    await assert.rejects(pack([lib], "md", true), /附件分块校验失败/)
    await assert.rejects(pack(["unknown"], "md"), /请选择/)
    const mobileResult = await r.shareLibraries(repo, [other], "md", () => {})
    assert.equal(mobileResult.count, 1)
    assert.ok(r.mobile.shares.at(-1).endsWith(".zip"))
  } finally {
    await db.closeAsync()
  }
})

test("关闭自动同步后，两端启动检查均不读取安全凭据", async () => {
  let reads = 0
  const get = r.secrets.get
  r.secrets.get = async () => { reads++; return null }
  r.mobile.secureItems.get = () => { reads++; return undefined }
  try {
    for (const repo of [r.repo, mobileRepo]) {
      await repo.setPreference("selectedSync", "s3")
      await repo.setPreference("activeSync", "s3")
      await repo.setPreference("syncConfiguration:s3", {kind:"s3", target:"a".repeat(64), autoSync:false})
    }
    await r.autoSync()
    await r.autoSyncIfEnabled(mobileRepo)
    assert.equal(reads, 0)
    // Positive control: enabling the preference still requires secure-store consent.
    for (const repo of [r.repo, mobileRepo])
      await repo.setPreference("syncConfiguration:s3", {kind:"s3", target:"a".repeat(64), autoSync:true})
    await r.autoSync()
    await r.autoSyncIfEnabled(mobileRepo)
    assert.equal(reads, 2)
  } finally {
    r.secrets.get = get
    delete r.mobile.secureItems.get
  }
})

test("索引写入中断后重新创建同步实例，按目标复用已上传对象并清除临时记录", async () => {
  const db = r.mobile.makeSQLite()
  try {
    await r.initializeDatabase(db)
    const repo = new r.DocumentRepository(db)
    await repo.create("note", "inbox", "续传", rich("本地测试"))
    const cloud = new Cloud()
    let interrupted = true, writes = 0
    const provider = {
      read: cloud.read.bind(cloud),
      matches: async (key:string, tag:string, size:number) => {
        const object = cloud.objects.get(key)
        return object?.etag === tag && object.bytes.length === size
      },
      write: async (key:string, bytes:Uint8Array, condition:any) => {
        if (key === "manifest.json" && interrupted) throw Error("模拟中断")
        if (key !== "manifest.json") writes++
        return cloud.write(key, bytes, condition)
      },
    }
    const run = () => new r.SyncEngine(provider, new r.MobileSyncStore(repo, "resume")).run()
    await assert.rejects(run(), /模拟中断/)
    const before = writes
    assert.ok(before > 0)
    const key = [...cloud.objects.keys()][0]
    assert.equal(await new r.MobileSyncStore(repo, "other").receipt(key), null)
    assert.ok(await new r.MobileSyncStore(repo, "resume").receipt(key))
    interrupted = false
    await run()
    assert.equal(writes, before)
    assert.equal(await new r.MobileSyncStore(repo, "resume").receipt(key), null)
  } finally { await db.closeAsync() }
})

test("桌面凭据并发读取合并，未改配置跳过写入，换密钥和授权立即生效", async () => {
  const {get, set} = r.secrets
  const records = new Map<string,string>()
  let reads = 0, writes = 0
  r.secrets.get = async (key:string) => {
    reads++
    await new Promise(resolve => setTimeout(resolve, 10))
    return records.get(key) ?? null
  }
  r.secrets.set = async (key:string, raw:string) => { writes++; records.set(key,raw) }
  const c = {kind:"s3", target:"", autoSync:false, config:{
    vendor:"tencent", endpoint:"https://cos.ap-guangzhou.myqcloud.com", region:"ap-guangzhou",
    bucket:"notes-1250000000", prefix:"notes", pathStyle:false, allowHttp:false,
  }}
  const s = {accessKey:"fixture",secretKey:"fixture-secret",sessionToken:undefined}
  try {
    const saved = await r.saveSync(c,s)
    assert.equal((await r.loadSync("s3")).credentials.secretKey,s.secretKey)
    assert.deepEqual([reads,writes],[0,1])
    r.clearSyncCredentials()
    const results = await Promise.all(Array.from({length:8},()=>r.loadSync("s3")))
    assert.ok(results.every(result=>result.credentials.secretKey===s.secretKey))
    results[0].credentials.secretKey = "modified"
    assert.equal((await r.loadSync("s3")).credentials.secretKey,s.secretKey)
    await r.saveSync(c,s)
    await r.loadSync("s3")
    assert.deepEqual([reads,writes],[1,1])
    const rotated = {...s,secretKey:"rotated"}
    await r.saveSync(c,rotated)
    assert.equal((await r.loadSync("s3")).credentials.secretKey,"rotated")
    await r.saveSync({...c,autoSync:true},rotated)
    assert.equal((await r.loadSync("s3")).authorized,true)
    assert.deepEqual([reads,writes],[1,3])
    await r.repo.setPreference("syncConfiguration:s3",{...saved,config:{...saved.config,endpoint:"https://wrong.invalid"}})
    assert.equal((await r.loadSync("s3")).credentials,null)
    await r.repo.setPreference("syncConfiguration:s3",{...saved,target:"b".repeat(64)})
    assert.equal((await r.loadSync("s3")).credentials,null)
    assert.equal(reads,2)
  } finally {
    r.clearSyncCredentials()
    Object.assign(r.secrets,{get,set})
  }
})

test("取消钥匙串授权后回焦不再弹窗，手动读取可重试，写入失败不缓存新值", async () => {
  const {get,set} = r.secrets
  let reads = 0, raw = ""
  const c = {kind:"webdav",target:"",autoSync:true,config:{url:"https://example.invalid/dav/",prefix:"notes",allowHttp:false}}
  const s = {username:"fixture",password:"original"}
  r.secrets.set = async (_:string,value:string)=>{ raw=value }
  r.secrets.get = async ()=>{ if (++reads===1) throw Error("用户取消"); return raw }
  try {
    await r.saveSync(c,s)
    r.clearSyncCredentials()
    await r.autoSync()
    await r.autoSync()
    assert.equal(reads,1)
    assert.equal((await r.loadSync("webdav")).credentials.password,s.password)
    assert.equal(reads,2)
    r.secrets.set = async ()=>{ throw Error("保存失败") }
    await assert.rejects(r.saveSync(c,{...s,password:"changed"}),/保存失败/)
    await r.autoSync()
    assert.equal(reads,2)
    assert.equal((await r.loadSync("webdav")).credentials.password,s.password)
    assert.equal(reads,3)
  } finally {
    r.clearSyncCredentials()
    Object.assign(r.secrets,{get,set})
  }
})
