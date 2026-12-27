import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createSaveStatus } from '../src/components/saveStatus'

test('continuous edits share one saving message; only the latest settled save reports success', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const states: string[] = [], status = createSaveStatus(value => states.push(value))
  status.changed(); const first = status.version()
  status.saved(first); t.mock.timers.tick(1000)
  status.changed(); status.saved(first); t.mock.timers.tick(2000)
  assert.deepEqual(states, ['正在自动保存…'])
  status.saved(status.version()); t.mock.timers.tick(1199)
  assert.equal(states.length, 1)
  t.mock.timers.tick(1); assert.deepEqual(states, ['正在自动保存…','已保存在本机'])
  status.dispose()
})
test('errors appear immediately, retry recovers, disposal cancels pending messages', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const states: string[] = [], status = createSaveStatus(value => states.push(value))
  status.changed(); status.saved(status.version()); status.failed()
  t.mock.timers.tick(2000); assert.equal(states.at(-1), '保存失败')
  status.changed(); status.saved(status.version()); t.mock.timers.tick(1200)
  assert.equal(states.at(-1), '已保存在本机')
  status.changed(); status.dispose(); status.saved(status.version()); t.mock.timers.tick(2000)
  assert.equal(states.at(-1), '正在自动保存…')
})
