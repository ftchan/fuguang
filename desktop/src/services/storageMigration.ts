// Keep the lock across draft flushing and native cutover, including focus events
// from the folder picker. The exit handler waits for this job before quitting.
let migration: Promise<void> | undefined
export const isMigrating = () => !!migration
export const waitForMigration = () => migration?.catch(() => {})

export function requireStableStorage() {
  if (migration) throw new Error("正在迁移存储位置，请稍候")
}

export function withStorageMigration(task: () => Promise<void>) {
  requireStableStorage()
  migration = Promise.resolve().then(task).finally(() => { migration = undefined })
  return migration
}
