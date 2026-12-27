import { useEffect, useLayoutEffect, useRef, useState, type HTMLAttributes } from "react"
import { DRAG_SLOP, RAIL_CLOSED, RAIL_MAX, RAIL_MIN, RAIL_SNAP, expandedWidth, railAfterDrag } from "../services/sidebar"

export function useSidebar() {
  const [closed, setClosed] = useState(() => localStorage.getItem("shiye-rail") === "collapsed")
  const [preferred, setPreferred] = useState(() => {
    const saved = Number(localStorage.getItem("shiye-rail-width"))
    return Number.isFinite(saved) && saved >= RAIL_MIN ? expandedWidth(saved) : 244
  })
  const [preview, setPreview] = useState<number | null>(null)
  const drag = useRef<{ id: number; x: number; width: number; moved: boolean } | null>(null)
  const width = preview ?? (closed ? RAIL_CLOSED : preferred)
  const collapsed = preview === null ? closed : preview <= RAIL_SNAP
  const dragging = preview !== null
  const previous = useRef(width)

  // Interpolate one boundary for the grid, grip and fixed tools.
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.toggle("rail-motion", !dragging && previous.current !== width)
    previous.current = width
    root.style.setProperty("--rail", width + "px")
    root.style.setProperty("--rail-open-width", preferred + "px")
    document.body.classList.toggle("resizing-rail", dragging)
  }, [width, dragging, preferred])
  useLayoutEffect(() => () => {
    document.documentElement.classList.remove("rail-motion")
    document.documentElement.style.removeProperty("--rail")
    document.documentElement.style.removeProperty("--rail-open-width")
    document.body.classList.remove("resizing-rail")
  }, [])
  useEffect(() => {
    localStorage.setItem("shiye-rail", closed ? "collapsed" : "open")
    localStorage.setItem("shiye-rail-width", String(preferred))
  }, [closed, preferred])

  function cancel() {
    drag.current = null
    setPreview(null)
  }
  function toggle() {
    cancel()
    setClosed(value => !value)
  }
  function commit(next: number) {
    cancel()
    setClosed(next === RAIL_CLOSED)
    if (next !== RAIL_CLOSED) setPreferred(expandedWidth(next))
  }
  const divider: HTMLAttributes<HTMLDivElement> = {
    className: "rail-resize-edge",
    role: "separator", tabIndex: 0, "aria-orientation": "vertical",
    "aria-label": "调整侧边栏宽度",
    "aria-valuemin": RAIL_CLOSED, "aria-valuemax": RAIL_MAX, "aria-valuenow": width,
    "aria-valuetext": collapsed ? "已收起" : width + " 像素",
    title: dragging ? undefined : "左右拖动调整侧边栏宽度",
    onTransitionEnd(event) {
      if (event.target === event.currentTarget && event.propertyName === "left") {
        document.documentElement.classList.remove("rail-motion")
      }
    },
    onPointerDown(event) {
      if (event.button !== 0 || drag.current) return
      event.preventDefault()
      // Keep keyboard control after release without leaving the drag line painted.
      event.currentTarget.dataset.pointerFocus = "true"
      event.currentTarget.focus({ preventScroll: true })
      const start = event.currentTarget.previousElementSibling?.getBoundingClientRect().width || width
      drag.current = { id: event.pointerId, x: event.clientX, width: start, moved: false }
      event.currentTarget.setPointerCapture(event.pointerId)
    },
    onPointerMove(event) {
      const d = drag.current
      if (!d || event.pointerId !== d.id) return
      const dx = event.clientX - d.x
      if (!d.moved && Math.abs(dx) <= DRAG_SLOP) return
      d.moved = true
      const minimum = closed ? RAIL_CLOSED : RAIL_MIN
      setPreview(Math.round(Math.max(minimum, Math.min(RAIL_MAX, d.width + dx))))
    },
    onPointerUp(event) {
      const d = drag.current
      if (!d || event.pointerId !== d.id) return
      const dx = event.clientX - d.x
      if (d.moved || Math.abs(dx) > DRAG_SLOP) commit(railAfterDrag(closed, d.width + dx))
      else cancel()
    },
    onPointerCancel: cancel,
    onLostPointerCapture: cancel,
    onBlur(event) { delete event.currentTarget.dataset.pointerFocus },
    onKeyDown(event) {
      delete event.currentTarget.dataset.pointerFocus
      switch (event.key) {
        case "Escape": if (!drag.current) return; cancel(); break
        case "Home": commit(RAIL_CLOSED); break
        case "End": commit(RAIL_MAX); break
        case "ArrowRight": commit(closed ? preferred : preferred + 16); break
        case "ArrowLeft": commit(closed || preferred <= RAIL_MIN ? RAIL_CLOSED : preferred - 16); break
        default: return
      }
      event.preventDefault()
    },
  }
  return { collapsed, toggle, divider }
}
