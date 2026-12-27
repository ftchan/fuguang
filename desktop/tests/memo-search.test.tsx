import { test } from 'node:test';
import assert from 'node:assert/strict';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM } from 'jsdom';
import { useMemoSearch } from '../src/services/useMemoSearch';

test('search debounces bursts, bounds sustained typing, and waits for IME completion', async () => {
  const dom = new JSDOM('<div id="root"></div>');
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, IS_REACT_ACT_ENVIRONMENT: true });
  let result = '';
  function Probe({ value, composing = false }: { value: string; composing?: boolean }) {
    result = useMemoSearch(value, composing);
    return null;
  }
  const root = createRoot(document.getElementById('root')!);
  const render = async (value: string, composing = false) => { await act(async () => root.render(<Probe value={value} composing={composing} />)); };
  const wait = async (ms: number) => { await act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); }); };
  try {
    await render('');
    await render('a');
    await wait(100);
    await render('ab');
    assert.equal(result, '');
    await wait(350);
    assert.equal(result, 'ab');
    for (let i = 0; i < 12; i++) { await render(`typing${i}`); await wait(100); }
    assert.notEqual(result, 'ab', 'continuous input must update within the maximum wait');
    await wait(350);
    assert.equal(result, 'typing11');
    await render('中文', true);
    await wait(350);
    assert.equal(result, 'typing11');
    await render('中文');
    await wait(350);
    assert.equal(result, '中文');
    await render('');
    assert.equal(result, '');
  } finally {
    await act(async () => root.unmount());
    dom.window.close();
  }
});
