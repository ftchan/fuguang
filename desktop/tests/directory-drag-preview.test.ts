import {test} from 'node:test'
import assert from 'node:assert/strict'
import {JSDOM} from 'jsdom'
import {createDirectoryDragPreview} from '../src/components/directoryDragPreview'

test('drag preview excludes pressed controls and duplicate identity while preserving title and icon', () => {
  const dom = new JSDOM('<div id="row" class="selected"><button class="tree-leading"><span class="design-icon"><span class="design-icon-mask"></span></span></button><button class="tree-copy" data-pressed="true"><strong>原标题</strong></button><button class="tree-more">更多</button></div>')
  const row = dom.window.document.getElementById('row')!
  const preview = createDirectoryDragPreview(row, '<标题>')
  assert.equal(preview.querySelector('button,[data-pressed],#row'), null)
  assert.equal(preview.querySelectorAll('.design-icon').length, 1)
  assert.equal(preview.textContent, '<标题>')
  assert.equal(preview.getAttribute('aria-hidden'), 'true')
  assert.ok(row.querySelector('[data-pressed]'))
  dom.window.close()
})
