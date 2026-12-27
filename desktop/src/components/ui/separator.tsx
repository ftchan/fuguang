import {Separator as HeroSeparator} from '@heroui/react'
export function Separator({orientation,className}:{orientation?:string;className?:string}){return <HeroSeparator orientation={orientation==='vertical'?'vertical':'horizontal'} className={className}/>}
