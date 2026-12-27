import type {KnowledgeBase} from '@yumo/core/domain/document.ts'
import { LibraryMark } from "./LibraryMark"
import {Action} from './Design'

export function LibraryChoices({libraries,onChoose}:{libraries:readonly Pick<KnowledgeBase,'id'|'name'|'cover'>[];onChoose(id:string):void}) {
  return <>{libraries.map(library=>{
    return <Action key={library.id} className="setting-row" onClick={()=>onChoose(library.id)}><LibraryMark id={library.id} cover={library.cover} className="library-choice-icon" size={18}/>{library.name}</Action>
  })}</>
}
