import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ask, baseUrl, defaults, requestBody, modelList, withModels, tokenUsage, contextWindow, contextRatio } from '../src/domain/chat';
test('AI settings normalize compatible endpoints and reject unsafe or malformed addresses', () => {
  assert.equal(baseUrl(' https://example.org/v1/chat/completions/ '), 'https://example.org/v1');
  for (const url of [
    'http://example.org',
    'https://key@example.org',
    'invalid',
    'https://example.org?token=a',
    'https://example.org/#foo',
  ])
    assert.throws(() => baseUrl(url));
});
test('Only bounded conversation history plus explicitly selected material is sent', () => {
  const history = Array.from({ length: 14 }, (_, i) => ({
    question: 'Q' + i,
    answer: 'A' + i,
    labels: ['prior material'],
  }));
  const body = requestBody(defaults, history, '本次问题', ['附件内容']);
  assert.equal(body.messages.length, 25);
  assert.equal(body.messages[0].content, 'Q2');
  assert.ok(!JSON.stringify(body).includes('prior material'));
  assert.match(body.messages.at(-1)!.content, /附件内容/);
  assert.throws(() => requestBody(defaults, history, '超限', ['a'.repeat(80000)]));
  assert.equal(body.reasoning_effort, 'high');
  assert.equal('thinking' in requestBody({ ...defaults, model: 'another' }, [], '问', []), false);
  assert.deepEqual(requestBody({ ...defaults, effort: 0 }, [], '问', []).thinking, { type: 'disabled' });
});
test('Mock compatible chat returns answer and token usage, never includes key in body', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://example.org/v1/chat/completions');
    assert.equal((init.headers as any).Authorization, 'Bearer mock-secret');
    assert.ok(!String(init.body).includes('mock-secret'));
    return Response.json({ choices: [{ message: { content: '回答' } }], usage: { total_tokens: 42 } });
  });
  const config = { ...defaults, endpoint: 'https://example.org/v1' };
  const signal = new AbortController().signal;
  await assert.rejects(ask(config, '', [], '问题', [], signal));
  assert.equal(mock.mock.calls.length, 0);
  assert.deepEqual(await ask(config, 'mock-secret', [], '问题', [], signal), { answer: '回答', tokens: 42 });
  mock.mock.mockImplementation(async () => new Response('mock-secret', { status: 401 }));
  await assert.rejects(ask(config, 'mock-secret', [], '问题', [], signal), /401/);
  mock.mock.mockImplementation(async () => Response.json({ choices: [] }));
  await assert.rejects(ask(config, 'mock-secret', [], '问题', [], signal), /有效回答/);
});

test('旧版自定义模型切换后仍可选，用户可以删除全部预设并保存排序', () => {
  const legacy = { ...defaults, model: 'company/one' };
  const models = modelList(legacy);
  assert.deepEqual(models, ['company/one', 'deepseek-v4-flash', 'deepseek-v4-pro']);
  assert.deepEqual(modelList({ ...legacy, models, model: defaults.model }), models);
  const custom = withModels(legacy, [' team/b ', 'team/a'], 1);
  assert.deepEqual(modelList(JSON.parse(JSON.stringify(custom))), ['team/b', 'team/a']);
  assert.equal(requestBody(custom, [], '问题', []).model, 'team/a');
  assert.throws(() => withModels(custom, ['a', ' a'], 0), /重复/);
  assert.throws(() => withModels(custom, [' '], 0), /填写模型名称/);
});

test('用量保留服务端总数，缺失明细不显示为零', () => {
  assert.deepEqual(tokenUsage({ prompt_tokens: 8, completion_tokens: 2, total_tokens: 12 }),
    { tokens: 12, input: 8, output: 2 });
  assert.deepEqual(tokenUsage({ prompt_tokens: 8, completion_tokens: 0 }), { tokens: 8, input: 8, output: 0 });
  assert.deepEqual(tokenUsage({ prompt_tokens: 8, completion_tokens: -1 }), { tokens: undefined, input: 8 });
  assert.deepEqual(tokenUsage(), { tokens: undefined });
});


test('上下文占比按官方模型窗口和实际输入计算，缺失数据时不推算', () => {
  const usage = tokenUsage({ prompt_tokens: 250000, completion_tokens: 50000, total_tokens: 300000 });
  for (const model of ['deepseek-flash', 'deepseek-v4-flash', 'deepseek-v4-pro']) {
    const capacity = contextWindow({ ...defaults, endpoint: 'https://api.deepseek.com/v1', model });
    assert.equal(capacity, 1_000_000);
    assert.equal(contextRatio(usage.input, capacity), 0.25);
  }
  assert.equal(contextWindow({ ...defaults, endpoint: 'https://example.org' }), null);
  assert.equal(contextWindow({ ...defaults, model: 'custom' }), null);
  assert.equal(contextRatio(200, null), null);
  assert.equal(contextRatio(tokenUsage({ total_tokens: 800 }).input, 1000), null);
  assert.equal(contextRatio(0, 1000), 0);
  assert.equal(contextRatio(1100, 1000), 1);
});
