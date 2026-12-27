import {Children,isValidElement,type ReactNode} from 'react'
import {Tooltip as HeroTooltip} from '@heroui/react'
export function TooltipProvider({children}:{children:ReactNode;delayDuration?:number}){return <>{children}</>}
export function Tooltip({children}:{children:ReactNode}){const nodes=Children.toArray(children).filter(isValidElement) as any[];const trigger=nodes.find(x=>x.type===TooltipTrigger);const content=nodes.find(x=>x.type===TooltipContent);return <HeroTooltip delay={300}>{trigger?.props.children}<HeroTooltip.Content placement={content?.props.side==='right'?'right':'top'} offset={content?.props.sideOffset}>{content?.props.children}</HeroTooltip.Content></HeroTooltip>}
export function TooltipTrigger(_props:{children:ReactNode;asChild?:boolean}){return null}
export function TooltipContent(_props:{children:ReactNode;side?:string;sideOffset?:number}){return null}
