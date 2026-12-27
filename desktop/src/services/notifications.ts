import {toast} from '@heroui/react'

/** All desktop operation results share HeroUI's single toast queue. */
export function showToast(text:string,undo?:()=>Promise<void>) {
  const variant=/失败|错误|Error|无效|不存在/i.test(text)?'danger':/请先|不能|无法|冲突/.test(text)?'warning':/已|成功/.test(text)?'success':'default'
  return toast(text,{
    variant,
    timeout:variant==='danger'?5000:2200,
    actionProps:undo?{
      children:'撤销',variant:'ghost',className:'document-undo-action',
      onPress:()=>void undo().then(()=>toast.clear()).catch(error=>showToast(`撤销失败：${String(error)}`)),
    }:undefined,
  })
}
