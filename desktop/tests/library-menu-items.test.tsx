import {test} from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {libraryMenuItems,singleLibraryAction} from '../src/components/libraryMenuItems'

test('business actions become Ant menu data without nested interactive controls',()=>{
  let invoked=0
  const items=libraryMenuItems(<div><><button role="menuitem" onClick={()=>invoked++}><i/>名称与简介<b/></button><div className="library-menu-divider"/><button role="menuitem" className="danger" disabled><i/>删除</button></></div>)
  assert.equal(items.length,3)
  const first=items[0] as any,last=items[2] as any
  assert.ok(first.icon)
  assert.equal(renderToStaticMarkup(first.label),'<span class="library-dropdown-label">名称与简介<b></b></span>')
  first.onClick()
  assert.equal(invoked,1)
  assert.equal((items[1] as any).type,'divider')
  assert.equal(last.danger,true)
  assert.equal(last.disabled,true)
})
test('loading and error messages are disabled menu entries',()=>{
  const items=libraryMenuItems(<p>正在读取…</p>) as any[]
  assert.equal(items[0].disabled,true)
  assert.equal(items[0].label,'正在读取…')
})

test('only one visible action selects Popover, including disabled actions but excluding dividers and status',()=>{
  assert.equal(singleLibraryAction(libraryMenuItems(<p>正在读取…</p>)),null)
  const one=libraryMenuItems(<><div className="library-menu-divider"/>{false && <button role="menuitem">隐藏</button>}<button role="menuitem" disabled>删除</button></>)
  assert.equal(singleLibraryAction(one)?.disabled,true)
  assert.equal(singleLibraryAction(libraryMenuItems(<><button role="menuitem">编辑</button><button role="menuitem" disabled>删除</button></>)),null)
})
