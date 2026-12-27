import {test} from 'node:test'
import assert from 'node:assert/strict'
import React, {act, useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {JSDOM} from 'jsdom'
import {ModalPresence, useModalPresence} from '../src/components/ModalPresence'

test('conditional dialogs remain mounted through exit and reopen as fresh dialogs', async () => {
  const dom = new JSDOM('<div id="root"></div>')
  Object.assign(globalThis, {window:dom.window, document:dom.window.document, IS_REACT_ACT_ENVIRONMENT:true})
  const root = createRoot(document.getElementById('root')!)
  let presence: ReturnType<typeof useModalPresence>
  let mounts = 0, unmounts = 0
  function Dialog() {
    presence = useModalPresence()
    useEffect(() => { mounts++; return () => { unmounts++ } }, [])
    return <div role="dialog" data-open={presence?.open}/>
  }
  const render = async (open:boolean) => {await act(async () => root.render(<ModalPresence>{open && <Dialog/>}</ModalPresence>))}
  try {
    await render(true)
    await render(false)
    assert.equal(presence!.open, false)
    assert.equal(unmounts, 0, 'exit starts before unmount')
    assert.ok(document.querySelector('[role=dialog]'))
    await act(async () => presence!.afterClose())
    assert.equal(unmounts, 1)
    assert.equal(document.querySelector('[role=dialog]'), null)
    await render(true)
    assert.equal(mounts, 2)
    assert.equal(presence!.open, true)
    // An internally initiated exit finishes before the parent hides the slot.
    await act(async () => presence!.afterClose())
    await render(false)
    assert.equal(unmounts, 2)
    await render(true)
    assert.equal(mounts, 3)
    await render(false)
    await render(true)
    assert.equal(presence!.open, true, 'reopening during exit cancels removal')
    assert.equal(unmounts, 2)
  } finally {
    await act(async () => root.unmount())
    dom.window.close()
  }
})
