import { Icon } from "./Icon"
import { useRef, useState } from "react"
import { Input } from "./ui/input"
import { Button } from "./ui/button"
import { MemoTags } from "./MemoTags"
import { filterTagSuggestions, normalizeTagText, parseTagDraft } from "../services/tagInput"

export function TagInput({
  tags,
  allTags,
  onChange,
}: {
  tags: string[]
  allTags: string[]
  onChange(tags: string[]): void
}) {
  const [value, setValue] = useState("")
  const inputRef = useRef<HTMLInputElement>(null)
  const draft = parseTagDraft(value, tags)
  const normalizedQuery = normalizeTagText(value)
  const suggestions = filterTagSuggestions(allTags, tags, value)
  const showQuickCreate =
    draft.ok &&
    draft.candidates.length === 1 &&
    !allTags.includes(draft.candidates[0])

  const commitTags = (nextToAdd: string[]) => {
    if (!nextToAdd.length) return
    const merged = [...tags]
    for (const tag of nextToAdd) {
      if (!merged.includes(tag)) merged.push(tag)
    }
    onChange(merged)
    setValue("")
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  const handleSubmit = () => {
    if (!draft.ok) return
    commitTags(draft.candidates)
  }

  return (
    <div className="tag-input">
      <div className="tag-input-row">
        <Input
          ref={inputRef}
          autoFocus
          className="tag-input-field"
          aria-label="添加标签"
          aria-invalid={!draft.ok && draft.reason === "too_long"}
          placeholder="输入或搜索标签"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault()
              handleSubmit()
            }
          }}
        />
        <Button
          type="button"
          className="tag-input-submit"
          variant="default"
          disabled={!draft.ok}
          onClick={handleSubmit}
        >
          添加
        </Button>
      </div>

      {!draft.ok && draft.feedback && (
        <p
          className={`tag-input-feedback ${draft.reason === "too_long" ? "error" : ""}`}
          role="status"
          aria-live="polite"
        >
          {draft.feedback}
        </p>
      )}

      {showQuickCreate && (
        <Button
          type="button"
          variant="ghost"
          className="tag-create-option"
          onClick={() => commitTags(draft.candidates)}
        >
          <Icon name="plus" size={15}/>
          <span>创建标签</span>
          <strong>#{draft.candidates[0]}</strong>
        </Button>
      )}

      {tags.length > 0 && (
        <div className="tag-input-section">
          <div className="tag-input-heading">
            <span>已添加</span>
            <span>{tags.length}</span>
          </div>
          <MemoTags className="tag-input-selected" tags={tags} onChange={onChange} prefix="#" />
        </div>
      )}

      {suggestions.length > 0 && (
        <div className="tag-input-section tag-input-section-suggestions">
          <div className="tag-input-heading">
            <span>{normalizedQuery ? "匹配标签" : "已有标签"}</span>
          </div>
          <div className="tag-suggestions">
            {suggestions.map((tag) => (
              <Button
                type="button"
                key={tag}
                variant="ghost"
                className="tag-suggestion-item"
                onClick={() => commitTags([tag])}
              >
                #{tag}
              </Button>
            ))}
          </div>
        </div>
      )}

      {tags.length === 0 && suggestions.length === 0 && !normalizedQuery && (
        <p className="tag-input-empty">输入标签后按回车或点击「添加」，支持逗号分隔多个标签</p>
      )}
    </div>
  )
}
