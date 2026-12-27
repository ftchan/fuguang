import {Radio,RadioGroup as HeroRadioGroup} from '@heroui/react'
import type {ComponentProps, ReactNode} from 'react'
export function RadioGroup({onValueChange,...props}:ComponentProps<typeof HeroRadioGroup> & {onValueChange?(v:string):void}){return <HeroRadioGroup {...props} onChange={onValueChange}/>}
export function RadioGroupItem({children, ...props}:Omit<ComponentProps<typeof Radio>, "children"> & {children?: ReactNode}){return <Radio {...props}><Radio.Content aria-label={props.value} className="setting-line choice"><span className="setting-line-copy">{children}</span><Radio.Control><Radio.Indicator/></Radio.Control></Radio.Content></Radio>}
