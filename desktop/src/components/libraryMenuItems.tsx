import React, {Children,isValidElement,type ReactNode} from 'react'
import type {MenuItem} from './ui/action-menu'

type LibraryMenuItem=MenuItem
type ActionProps={children?:ReactNode;role?:string;className?:string;disabled?:boolean;onClick?:()=>void}
/** Adapt existing business actions into HeroUI menu data, never nested buttons. */
export function libraryMenuItems(children:ReactNode){
  const items:LibraryMenuItem[]=[]
  const visit=(nodes:ReactNode)=>Children.forEach(nodes,node=>{
    if(!isValidElement<ActionProps>(node))return
    const props=node.props
    if(props.className === 'menu-divider' || props.className?.includes('library-menu-divider')){
      items.push({type:'divider',key:`divider-${items.length}`});return
    }
    if(props.role==='menuitem'){
      const content=Children.toArray(props.children)
      const icon=isValidElement(content[0])?content.shift():undefined
      items.push({key:`action-${items.length}`,icon:icon ? <span className="library-dropdown-leading">{icon}</span> : undefined,disabled:props.disabled,danger:props.className?.split(' ').includes('danger'),
        label:<span className="library-dropdown-label">{content}</span>,onClick:()=>props.onClick?.()})
      return
    }
    if(node.type==='p'){
      items.push({key:`status-${items.length}`,disabled:true,label:props.children});return
    }
    visit(props.children)
  })
  visit(children)
  return items
}

/** Count visible business actions only; disabled actions still count. */
export function singleLibraryAction(items:LibraryMenuItem[]){
  const actions=items.filter(item=>item && String(item.key).startsWith('action-') && !('type' in item))
  const action=actions.length===1 ? actions[0] : null
  return action && !('children' in action) && !('type' in action) ? action : null
}
