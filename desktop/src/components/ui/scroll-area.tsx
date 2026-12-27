import type {ComponentProps,Ref} from 'react'
export function ScrollArea({viewportRef,children,style,...props}:ComponentProps<'div'> & {viewportRef?:Ref<HTMLDivElement>}){return <div {...props} style={style}><div ref={viewportRef} data-slot="scroll-area-viewport" style={{height:'100%',overflow:'auto',scrollbarGutter:'stable'}}>{children}</div></div>}
