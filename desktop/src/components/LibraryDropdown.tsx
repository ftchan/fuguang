import {iconSource} from "../services/ink"
import {useModalPresence} from './ModalPresence'
import {Button,Dropdown,Popover,Separator} from '@heroui/react'
import {libraryMenuItems,singleLibraryAction} from './libraryMenuItems'
import {useEffect,useMemo,type ReactNode,type CSSProperties} from 'react'
type MenuIcon = "file" | "folder" | "edit" | "image" | "pin" | "trash" | "plus" | "chevron" | "close"
export function LibraryMenuIcon({name}: {name: MenuIcon}) {
  return <span aria-hidden className="library-menu-icon" style={{"--menu-icon": `url("${iconSource(name)}")`} as CSSProperties}/>
}
export function LibraryDropdown({anchor,title,onClose,children,closeOnAction=true}:{closeOnAction?:boolean;anchor:HTMLElement;title:ReactNode;onClose():void;children:ReactNode}){
 const presence=useModalPresence(),open=presence?.open??true
 const anchorRef=useMemo(()=>({current:anchor}),[anchor])
 const items=libraryMenuItems(children),single=singleLibraryAction(items)
 const dismiss=()=>{onClose();if(anchor.isConnected)anchor.focus()}
 useEffect(()=>{if(open)return;const timer=setTimeout(()=>presence?.afterClose(),window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:350);return()=>clearTimeout(timer)},[open,presence])
 const label=typeof title==='string'?title:'操作'
 if(single)return <Popover.Content isOpen={open} onOpenChange={next=>{if(!next)dismiss()}} triggerRef={anchorRef} placement="bottom" className="popover library-single-popover"><Popover.Arrow/><Popover.Dialog className="popover__dialog" aria-label={label}><Button autoFocus variant={single.danger?'danger-soft':'ghost'} isDisabled={single.disabled} className="library-single-action" onPress={()=>{single.onClick?.();dismiss()}}>{single.label}</Button></Popover.Dialog></Popover.Content>
 return <Dropdown.Popover isOpen={open} onOpenChange={next=>{if(!next)dismiss()}} triggerRef={anchorRef} placement="bottom end" className="dropdown__popover library-dropdown"><Dropdown.Menu shouldCloseOnSelect={false} className="dropdown__menu" aria-label={label} autoFocus="first" onAction={key=>{items.find(i=>i.key===String(key))?.onClick?.();if(closeOnAction)dismiss()}}>{items.map(item=>item.type==='divider'?<Separator key={item.key}/>:<Dropdown.Item key={item.key} id={item.key} textValue={item.key} isDisabled={item.disabled} variant={item.danger?'danger':undefined}>{item.icon}{item.label}</Dropdown.Item>)}</Dropdown.Menu></Dropdown.Popover>
}
