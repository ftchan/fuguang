import { iconSource, type IconName } from "../services/ink"

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <span aria-hidden="true" className="design-icon" style={{ width: size, height: size, flexShrink: 0 }}>
      <span className="design-icon-mask" style={{ maskImage: `url("${iconSource(name)}")` }}/>
    </span>
  )
}
