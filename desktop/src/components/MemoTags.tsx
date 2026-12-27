import { Icon } from "./Icon"
import {Tag,TagGroup} from './ui/tag'

const tones = ["blue", "green", "amber", "purple", "gray"] as const

function tagTone(tag: string) {
  let hash = 0
  for (const char of tag) hash = (Math.imul(hash, 31) + char.codePointAt(0)!) >>> 0
  return tones[hash % tones.length]
}

export function MemoTags({tags,onChange,onAction,prefix='#',className}:{
  tags:string[]
  onChange?(tags:string[]):void
  onAction?(tag:string):void
  prefix?:string
  className?:string
}) {
  return <TagGroup aria-label="已添加标签" size="sm" className={className}
    onRemove={onChange?keys=>onChange(tags.filter(tag=>!keys.has(tag))):undefined}>
    <TagGroup.List>
      {tags.map(tag=><Tag data-tone={tagTone(tag)} id={tag} key={tag} textValue={tag} onAction={onAction?()=>onAction(tag):undefined}>
        {`${prefix}${tag}`}
        {onChange&&<Tag.RemoveButton aria-label={`移除标签：${tag}`}><Icon name="close" size={12}/></Tag.RemoveButton>}
      </Tag>)}
    </TagGroup.List>
  </TagGroup>
}
