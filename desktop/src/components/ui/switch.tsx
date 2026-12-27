import {Switch as HeroSwitch} from '@heroui/react'
import type {ComponentProps} from 'react'
export function Switch({onCheckedChange,checked,disabled,size,...props}:Omit<ComponentProps<typeof HeroSwitch>,'size'> & {checked?:boolean;disabled?:boolean;size?:'sm'|'default';onCheckedChange?(value:boolean):void}){return <HeroSwitch {...props} isSelected={checked} isDisabled={disabled} size={size==='sm'?'sm':'md'} onChange={onCheckedChange}><HeroSwitch.Content aria-label={props["aria-label"]}><HeroSwitch.Control><HeroSwitch.Thumb/></HeroSwitch.Control></HeroSwitch.Content></HeroSwitch>}
