import { useState, type ReactNode } from "react"
import { ContentPopover } from "./ui/popover"
import { Input } from "./ui/input"
import { Button } from "./ui/button"
import { Icon } from "./Design"
import {
  sortAndFilterMemoTags,
  toggleFilterTag,
  type MemoTagSummary,
} from "../services/memoFilter"

export function MemoFilterPopover({ open, onOpenChange, content, children }: {
  open: boolean
  onOpenChange(open: boolean): void
  content: ReactNode
  children: ReactNode
}) {
  return <ContentPopover open={open} onOpenChange={onOpenChange} placement="bottomRight"
    className="memo-filter-popover" dialogLabel="筛选小记"
    content={<div className="memo-filter-panel">{content}</div>}>
    {children}
  </ContentPopover>
}

export function MemoFilterTags({ archived, allTags, selectedTags, onTagsChange }: {
  archived: boolean
  allTags: MemoTagSummary[]
  selectedTags: string[]
  onTagsChange(tags: string[]): void
}) {
  const [search, setSearch] = useState("")
  const showSearch = allTags.length >= 6 || !!search.trim()
  const visibleTags = sortAndFilterMemoTags(allTags, selectedTags, search)

  return (
    <div className="memo-filter-tags-section">
      <div className="memo-filter-section-head">
        <span>标签</span>
        {selectedTags.length > 0 && (
          <div className="memo-filter-section-actions">
            <span className="memo-filter-count-badge">已选 {selectedTags.length}</span>
            <Button
              type="button"
              variant="ghost"
              className="memo-filter-clear-tags"
              onClick={() => onTagsChange([])}
            >
              清空
            </Button>
          </div>
        )}
      </div>

      {showSearch && (
        <div className="memo-filter-search-wrap">
          <Icon name="search" size={14} />
          <Input
            className="memo-filter-search"
            aria-label="搜索标签"
            placeholder="搜索标签…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <Button
              type="button"
              variant="ghost"
              className="memo-filter-search-clear"
              aria-label="清除标签搜索"
              onClick={() => setSearch("")}
            >
              <Icon name="close" size={12} />
            </Button>
          )}
        </div>
      )}

      {visibleTags.length > 0 ? (
        <div className="memo-filter-tag-list" role="group" aria-label="按标签筛选">
          {visibleTags.map((item) => {
            const isSelected = selectedTags.includes(item.tag)
            return (
              <Button
                type="button"
                key={item.tag}
                variant="ghost"
                className={`memo-filter-tag-row ${isSelected ? "selected" : ""}`}
                aria-pressed={isSelected}
                onClick={() => onTagsChange(toggleFilterTag(selectedTags, item.tag))}
              >
                <span className="memo-filter-tag-check" aria-hidden="true">
                  {isSelected && <Icon name="check" size={13} />}
                </span>
                <span className="memo-filter-tag-label"><span aria-hidden="true">#</span>{item.tag}</span>
                <span className="memo-filter-tag-count">{item.count}</span>
              </Button>
            )
          })}
        </div>
      ) : (
        <p className="memo-filter-empty">
          {search.trim() ? "未找到匹配标签" : archived ? "已归档小记中暂无标签" : "暂无标签"}
        </p>
      )}
    </div>
  )
}
