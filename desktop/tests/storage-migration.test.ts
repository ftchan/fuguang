import { test } from "node:test"
import assert from "node:assert/strict"
import { dailyBackupIfEnabled, createLocalBackup } from "../src/services/backup"
import { isMigrating, waitForMigration, withStorageMigration } from "../src/services/storageMigration"
import { applyPendingSync, autoSync, synchronize, syncInProgress, upgradeSync } from "../src/services/sync"

test("迁移时不发起后台备份、同步或应用远端内容，退出等待切换完成", async () => {
  let finish!: () => void
  const pending = new Promise<void>(resolve => { finish = resolve })
  const job = withStorageMigration(() => pending)
  const exit = waitForMigration()
  assert.ok(exit)
  assert.ok(isMigrating())
  assert.throws(() => withStorageMigration(async () => {}), /正在迁移/)
  await autoSync()
  await applyPendingSync()
  await dailyBackupIfEnabled()
  await assert.rejects(createLocalBackup(), /迁移/)
  for (const kind of ["webdav", "s3"] as const) {
    await assert.rejects(synchronize(kind), /迁移/)
    await assert.rejects(upgradeSync(kind, async () => assert.fail("不应执行升级备份")), /迁移/)
  }
  assert.ok(!syncInProgress())
  finish()
  await exit
  assert.ok(!isMigrating())
  await job
})

test("迁移失败时退出等待正常结束并解除互斥", async () => {
  const job = withStorageMigration(async () => { throw new Error("写入失败") })
  const exit = waitForMigration()
  await assert.rejects(job, /写入失败/)
  await exit
  assert.ok(!isMigrating())
  await withStorageMigration(async () => {})
})
