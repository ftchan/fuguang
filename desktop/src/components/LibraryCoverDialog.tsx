import {PresenceModal as Modal} from './ModalPresence'
import {useRef,useState} from 'react'
import {Button} from '@heroui/react'
import {parseLibraryCover,libraryCover,type BuiltinCoverId} from '@yumo/core/domain/libraryCover.ts'
import {CoverIconPicker} from './CoverIconPicker'
export function LibraryCoverDialog({inbox,value,onChange,onClose,notify}:{inbox?:boolean;name:string;value:string;onChange(value:string):Promise<void>;onClose():void;notify(message:string):void}){
 const [selected,setSelected]=useState<string|undefined>(()=>parseLibraryCover(value).image)
 const [busy,setBusy]=useState(false)
 const saving=useRef(false)
 const [picked,setPicked]=useState(false)
 const save=async()=>{
  if(saving.current||!picked||!selected)return
  saving.current=true;setBusy(true)
  try{
   await onChange(libraryCover('#FFFFFF',undefined,selected as BuiltinCoverId))
   notify('封面更换成功')
   onClose()
  }catch(error){notify(`封面更换失败：${String(error)}`)}
  finally{saving.current=false;setBusy(false)}
 }
 return <Modal open width={428} footer={<>
     <Button variant="secondary" isDisabled={busy} onPress={onClose}>取消</Button>
     <Button variant="primary" isDisabled={!picked} isPending={busy} onPress={()=>void save()}>确定</Button>
   </>} confirmLoading={busy} onCancel={()=>{if(!saving.current)onClose()}} title="更换封面" className="cover-icon-dialog"><CoverIconPicker inbox={inbox} value={selected} disabled={busy} onChange={id=>{setSelected(id);setPicked(true)}}/></Modal>
}
