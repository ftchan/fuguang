// A 40px navigation button with 12px on each side.
export const RAIL_CLOSED = 64
export const RAIL_MIN = 220
export const RAIL_MAX = 360
export const RAIL_SNAP = 176
export const DRAG_SLOP = 4

export function expandedWidth(value: number) {
  return Math.max(RAIL_MIN, Math.min(RAIL_MAX, Math.round(value)))
}

export function railAfterDrag(startedClosed: boolean, width: number) {
  // A deliberate short pull on the collapsed edge should also open the sidebar.
  const threshold = RAIL_CLOSED + DRAG_SLOP
  return startedClosed && width <= threshold ? RAIL_CLOSED : expandedWidth(width)
}
