import { Icon } from "../Icon"
import { Checkbox as HeroCheckbox } from "@heroui/react"
import type { ComponentProps, ReactNode } from "react"

type CheckboxProps = Omit<ComponentProps<typeof HeroCheckbox>, "isSelected" | "onChange" | "children"> & {
  children?: ReactNode
  disabled?: boolean
  checked?: boolean | "indeterminate"
  onCheckedChange?(value: boolean): void
}

export function Checkbox({ onCheckedChange, checked, disabled, children, ...props }: CheckboxProps) {
  return (
    <HeroCheckbox {...props} isSelected={checked === true} isIndeterminate={checked === "indeterminate"}
      isDisabled={disabled} onChange={onCheckedChange}>
      <HeroCheckbox.Content>
        <HeroCheckbox.Control>
          <HeroCheckbox.Indicator>
            {({ isSelected, isIndeterminate }) => isSelected || isIndeterminate
              ? <Icon name={isIndeterminate ? "divider" : "check"} size={14} /> : null}
          </HeroCheckbox.Indicator>
        </HeroCheckbox.Control>
        {children}
      </HeroCheckbox.Content>
    </HeroCheckbox>
  )
}
