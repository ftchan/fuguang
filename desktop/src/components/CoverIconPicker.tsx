import { Button, Tooltip } from "@heroui/react"
import type { BuiltinCoverId } from "@yumo/core/domain/libraryCover.ts"
import { coverIcons, inboxCoverIcon } from "../services/coverIcons"

export function CoverIconPicker({ inbox, value, disabled, onChange }: {
  inbox?: boolean
  value?: string
  disabled?: boolean
  onChange(id: BuiltinCoverId): void
}) {
  return <div className="cover-icon-grid" role="group" aria-label="知识库图标">
    {coverIcons.map(item => {
      const icon = inbox && item.id === inboxCoverIcon.id ? inboxCoverIcon : item
      return <Tooltip key={icon.id} delay={300}>
        <Button variant="ghost" isDisabled={disabled} aria-label={icon.label}
          aria-pressed={value === icon.id} className="cover-icon-option" onPress={() => onChange(icon.id)}>
          <span className="cover-icon-art"><img data-ink="true" src={icon.src} alt=""/></span>
        </Button>
        <Tooltip.Content>{icon.label}</Tooltip.Content>
      </Tooltip>
    })}
  </div>
}
