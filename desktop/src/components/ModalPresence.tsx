import {Icon} from "./Icon"
import React, {createContext, useContext, useState, useEffect, useRef, type ReactNode} from 'react'
import {Modal,Button} from '@heroui/react'

const PresenceContext = createContext<{open:boolean; afterClose():void} | null>(null)

/** Retain a conditional dialog until HeroUI completes its exit motion. */
export function ModalPresence({children}:{children:ReactNode}) {
  const open = !!children
  const [state, setState] = useState({child:children, open, exited:false})
  if (open !== state.open || (open && children !== state.child)) {
    setState({child:open ? children : state.child, open, exited:open && !state.open ? false : state.exited})
  }
  return <PresenceContext.Provider value={{open, afterClose:() => {
    // Also record exits initiated inside a dialog (e.g. useClosingState),
    // before its callback removes the parent's conditional child.
    setState(current => ({...current, exited:true}))
  }}}>{open ? children : state.exited ? null : state.child}</PresenceContext.Provider>
}

export const useModalPresence = () => useContext(PresenceContext)

export type ModalProps={open?:boolean;afterClose?():void;onCancel?():void;onOk?():void;title?:ReactNode;children?:ReactNode;footer?:ReactNode;width?:React.CSSProperties["width"];className?:string;centered?:boolean;destroyOnHidden?:boolean;okText?:string;cancelText?:string;okButtonProps?:{danger?:boolean};confirmLoading?:boolean}
export function PresenceModal({open=true,afterClose,onCancel,onOk,title,children,footer,width=480,className='',okText='确定',cancelText='取消',okButtonProps,confirmLoading}:ModalProps) {
 const presence=useModalPresence(),visible=open&&(presence?.open??true)
 const callback=useRef(()=>{});callback.current=()=>{afterClose?.();presence?.afterClose()}
 useEffect(()=>{if(visible)return;const timer=setTimeout(()=>callback.current(),window.matchMedia('(prefers-reduced-motion: reduce)').matches?0:350);return()=>clearTimeout(timer)},[visible])
 return <Modal.Backdrop isOpen={visible} onOpenChange={next=>{if(!next)onCancel?.()}} isDismissable={!confirmLoading} variant="opaque"><Modal.Container placement="center" className="yu-modal-container"><Modal.Dialog style={{width,maxWidth:'calc(100vw - 32px)'}} className={`yu-modal ${className}`}><Modal.Header><Modal.Heading>{title}</Modal.Heading></Modal.Header><Modal.CloseTrigger aria-label="关闭" isDisabled={confirmLoading} onPress={onCancel}><Icon name="close" size={16}/></Modal.CloseTrigger><Modal.Body>{children}</Modal.Body>{footer===null?null:<Modal.Footer>{footer??<><Button variant="secondary" onPress={onCancel} isDisabled={confirmLoading}>{cancelText}</Button><Button variant={okButtonProps?.danger?'danger':'primary'} onPress={onOk} isPending={confirmLoading}>{okText}</Button></>}</Modal.Footer>}</Modal.Dialog></Modal.Container></Modal.Backdrop>
}
