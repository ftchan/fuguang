import {Card as HeroCard} from '@heroui/react'
import type {ComponentProps} from 'react'
export function Card(props:ComponentProps<'div'>){return <HeroCard {...props}>{props.children}</HeroCard>}
export function CardHeader(props:ComponentProps<'div'>){return <HeroCard.Header {...props}/>}
export function CardTitle(props:ComponentProps<'div'>){return <HeroCard.Title {...props}/>}
export function CardContent(props:ComponentProps<'div'>){return <HeroCard.Content {...props}/>}
export function CardDescription(props:ComponentProps<'div'>){return <HeroCard.Description {...props}/>}
export function CardFooter(props:ComponentProps<'div'>){return <HeroCard.Footer {...props}/>}
export function CardAction(props:ComponentProps<'div'>){return <div {...props}/>}
