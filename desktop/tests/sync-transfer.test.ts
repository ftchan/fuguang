import test from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {parallel, transfer} from '@yumo/sync-core/transfer.ts'
import {entity, type LocalSyncStore} from '@yumo/sync-core/SyncEngine.ts'
import {hashBytes} from '@yumo/sync-core/S3Provider.ts'
import type {SyncProvider} from '@yumo/sync-core/SyncProvider.ts'

test('失败后停止调度，等待所有在途写入结束', async () => {
  let active = 0, started = 0
  await assert.rejects(parallel([0,1,2,3,4,5], async i => {
    active++; started++
    try {
      if (i === 0) throw Error('中断')
      await delay(10)
    } finally { active-- }
  }), /中断/)
  assert.equal(active, 0)
  assert.equal(started, 4)
})

test('取消后不再启动新对象', async () => {
  const controller = new AbortController()
  let started = 0
  await assert.rejects(parallel([0,1,2,3,4,5], async () => {
    started++
    controller.abort()
  },controller.signal), /取消/)
  assert.equal(started, 1)
})

test('四路传输，重试复用已验证对象，远端变更后恢复传输', async () => {
  const files = new Map<string, Uint8Array>()
  const items = new Map(Array.from({length: 10}, (_,i) => {
    const bytes = new Uint8Array([i,1,2]), hash = hashBytes(bytes)
    files.set(hash, bytes)
    const key = 'asset/' + hash
    return [key, entity(key, {id:hash, size:bytes.length})] as const
  }))
  const receipts = new Map<string,string>(), cloud = new Map<string,string>()
  const store = {
    asset: async (id:string) => files.get(id)!,
    receipt: async (key:string) => receipts.get(key) ?? null,
  } as LocalSyncStore
  const provider = {
    matches: async (key:string, tag:string) => cloud.get(key) === tag,
  } as SyncProvider
  let active = 0, peak = 0, writes = 0
  const progress: string[] = []
  const run = () => transfer(items, {}, {}, provider, store, s=>progress.push(s), async (key,bytes,hash) => {
    peak=Math.max(peak, ++active)
    await delay(4)
    assert.equal(hashBytes(bytes),hash)
    writes++
    cloud.set(key,hash)
    receipts.set(key,hash)
    active--
  })
  await run()
  assert.equal(peak,4)
  assert.equal(writes,20)
  assert.match(progress.at(-1)!,/10\/10.*剩余 0 项.*KB\/s/)
  cloud.delete([...cloud.keys()][0])
  await run()
  assert.equal(writes,21)
  assert.match(progress.at(-1)!,/复用 19/)
})
