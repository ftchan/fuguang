import {Chip} from '@heroui/react'
import type {ComponentProps} from 'react'
export function Badge({variant,children,...props}:ComponentProps<'span'> & {variant?:string}){return <Chip {...props} size="sm" color={variant==='destructive'?'danger':'default'}>{children}</Chip>}
