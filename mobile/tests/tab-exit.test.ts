import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTabExit, exitWindowMs } from '../src/domain/tabExit';
import { flushInlineDrafts, registerInlineDraft } from '../src/storage/memoDraft';

function setup(save: () => Promise<void> = async () => {}) {
  const events: string[] = [];
  const guard = createTabExit({
    prompt: visible => events.push(visible ? 'show' : 'hide'),
    save,
    exit: () => events.push('exit'),
    failed: () => events.push('error'),
  });
  return { ...guard, events };
}

test('首次返回拦截导航，超时、离开主页面后重新确认', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const guard = setup();
  assert.equal(guard.back(), true);
  assert.deepEqual(guard.events, ['show']);
  t.mock.timers.tick(exitWindowMs);
  guard.back();
  guard.reset();
  guard.back();
  assert.deepEqual(guard.events, ['show', 'hide', 'show', 'hide', 'show']);
  guard.reset();
});

test('确认退出等待小记和待办草稿，连按只退出一次', async () => {
  const calls: string[] = [];
  const pending = Promise.withResolvers<void>();
  const memo = registerInlineDraft(async () => { calls.push('memo'); await pending.promise; });
  const task = registerInlineDraft(async () => { calls.push('task'); });
  try {
    const guard = setup(flushInlineDrafts);
    guard.back();
    assert.deepEqual(calls, []);
    assert.equal(guard.back(), true);
    guard.back();
    assert.deepEqual(calls, ['memo', 'task']);
    assert.deepEqual(guard.events, ['show', 'hide']);
    pending.resolve();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(guard.events, ['show', 'hide', 'exit']);
  } finally {
    memo();
    task();
  }
});

test('保存期间切走不退出，保存失败留在应用内并允许重新确认', async () => {
  const pending = Promise.withResolvers<void>();
  const guard = setup(() => pending.promise);
  guard.back();
  guard.back();
  guard.reset();
  pending.resolve();
  await pending.promise;
  assert.deepEqual(guard.events, ['show', 'hide']);
  const failed = setup(async () => { throw Error('草稿未保存'); });
  failed.back();
  failed.back();
  await Promise.resolve();
  failed.back();
  assert.deepEqual(failed.events, ['show', 'hide', 'error', 'show']);
  failed.reset();
});
