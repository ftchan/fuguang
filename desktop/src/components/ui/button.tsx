import * as React from 'react'
import {Button as HeroButton} from '@heroui/react'
type Props = Omit<React.ComponentProps<'button'>,'color'> & {variant?:'default'|'destructive'|'outline'|'secondary'|'ghost'|'link';size?:string;asChild?:boolean}
export function Button({variant='default',size,asChild,children,type='button',className='',disabled,value,...props}:Props) {
 if(asChild && React.isValidElement(children)) return React.cloneElement(children,props)
 const primary=variant==='default'||/primary-wide|publish-button/.test(className)
 return <HeroButton {...(props as Omit<React.ComponentProps<typeof HeroButton>, 'children'>)} value={value===undefined?undefined:String(value)} type={type} isDisabled={disabled} variant={variant==='destructive'?'danger':primary?'primary':variant==='outline'?'outline':variant==='secondary'?'secondary':'ghost'} size={size==='sm'?'sm':size==='lg'?'lg':'md'} className={`yu-button ${className}`} data-slot="button">{children}</HeroButton>
}
