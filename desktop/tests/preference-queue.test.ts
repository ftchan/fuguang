import assert from 'node:assert/strict'
import test from 'node:test'
import { preferenceQueue } from '../../packages/core/src/storage/preferenceQueue.ts'

const defaults = { spellcheck: false, showWordCount: true, markdownShortcuts: true, startPage: 'last' }
function fixture() {
  let shown = { ...defaults }
  const rows: (typeof defaults)[] = []
  const queue = preferenceQueue(() => shown, value => { shown = value })
  const save = async (value: typeof defaults) => { rows.push(value) }
  return { ...queue, save, rows, get shown() { return shown } }
}

test('快速开关立即生效，退出等待最后一笔，重新读取保留开和关', async () => {
  const prefs = fixture()
  const gate = Promise.withResolvers<void>()
  void prefs.update({ spellcheck: true }, async value => { await gate.promise; await prefs.save(value) })
  void prefs.update({ showWordCount: false }, prefs.save)
  void prefs.update({ markdownShortcuts: false }, prefs.save)
  void prefs.update({ markdownShortcuts: true }, prefs.save)
  const final = { ...defaults, spellcheck: true, showWordCount: false }
  assert.deepEqual(prefs.shown, final)
  const flushed = prefs.flush()
  assert.equal(prefs.rows.length, 0)
  gate.resolve()
  await flushed
  assert.deepEqual(prefs.rows.map(row => row.markdownShortcuts), [true, true, false, true])
  assert.deepEqual({ ...defaults, ...prefs.rows.at(-1) }, final)
})

test('写入失败只撤销失败项，不丢弃后续选择', async () => {
  const prefs = fixture()
  const failed = prefs.update({ spellcheck: true }, async () => { throw Error('写入失败') })
  const saved = prefs.update({ showWordCount: false }, prefs.save)
  await assert.rejects(failed, /写入失败/)
  await saved
  assert.deepEqual(prefs.shown, { ...defaults, showWordCount: false })
  assert.deepEqual(prefs.rows, [prefs.shown])
})

test('连续失败恢复已保存值，下次打开可以继续修改', async () => {
  const prefs = fixture()
  const fail = async () => { throw Error('无法保存') }
  await prefs.update({ spellcheck: true }, prefs.save)
  await Promise.all([assert.rejects(prefs.update({ spellcheck: false }, fail)),
    assert.rejects(prefs.update({ showWordCount: false }, fail))])
  assert.deepEqual(prefs.shown, { ...defaults, spellcheck: true })
  await prefs.update({ spellcheck: false }, prefs.save)
  assert.deepEqual(prefs.rows.at(-1), defaults)
})

test('退出等待期间写入失败会报告错误，重试不会卡住', async () => {
  const prefs = fixture()
  const job = prefs.update({ spellcheck: true }, async () => { throw Error('保存失败') })
  await Promise.all([assert.rejects(job, /保存失败/), assert.rejects(prefs.flush(), /保存失败/)])
  await prefs.flush()
  await prefs.update({ spellcheck: true }, prefs.save)
  assert.equal(prefs.rows.at(-1)?.spellcheck, true)
})
