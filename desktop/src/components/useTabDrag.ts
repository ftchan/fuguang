import { useLayoutEffect, useRef, type PointerEvent as ReactPointerEvent } from "react"
import type { WorkspaceTab } from "../services/workspaceTabs"

// Preview with translations only. React keeps the same tab and editor mounted until drop.
export function useTabDrag(tabs: WorkspaceTab[], move: (id: string, target: string) => void) {
  const cancel = useRef<(() => void) | null>(null)
  const order = JSON.stringify(tabs.map(t => [t.id, t.pinned]))
  useLayoutEffect(() => () => cancel.current?.(), [order])

  return (event: ReactPointerEvent<HTMLButtonElement>, from: number) => {
    if (event.button !== 0 || !event.isPrimary || tabs[from].id === "home") return
    const groupStart = tabs[0].id === "home" ? 1 : 0
    const boundary = groupStart + tabs.filter(t => t.pinned).length
    const first = tabs[from].pinned ? groupStart : boundary
    const last = tabs[from].pinned ? boundary - 1 : tabs.length - 1
    if (first >= last) return
    cancel.current?.()
    const { pointerId, clientX: startX } = event
    const item = event.currentTarget.parentElement!
    const list = item.parentElement!
    const nodes = Array.from(list.children) as HTMLElement[]
    const boxes = nodes.map(node => node.getBoundingClientRect())
    const bounds = list.getBoundingClientRect()
    const initialScroll = list.scrollLeft
    const gap = boxes[1].left - boxes[0].right
    const box = boxes[from]
    const events = new AbortController()
    const options = { signal: events.signal }
    let x = startX, to = from, frame = 0, dragging = false

    function preview() {
      cancelAnimationFrame(frame)
      const max = list.scrollWidth - list.clientWidth
      const speed = x < bounds.left + 24 ? -10 : x > bounds.right - 24 ? 10 : 0
      if ((speed < 0 && list.scrollLeft > 0) || (speed > 0 && list.scrollLeft < max)) {
        list.scrollLeft = Math.max(0, Math.min(max, list.scrollLeft + speed))
        frame = requestAnimationFrame(preview)
      }
      const dx = Math.max(boxes[first].left - box.left, Math.min(
        boxes[last].right - box.right, x - startX + list.scrollLeft - initialScroll))
      item.style.translate = dx + "px"
      let target = from
      while (target > first && box.left + dx < boxes[target - 1].left + boxes[target - 1].width / 2) target--
      while (target < last && box.right + dx > boxes[target + 1].left + boxes[target + 1].width / 2) target++
      if (target === to) return
      to = target
      nodes.forEach((node, i) => {
        if (i === from) return
        const shift = i >= to && i < from ? 1 : i <= to && i > from ? -1 : 0
        node.style.translate = shift ? shift * (box.width + gap) + "px" : ""
      })
    }

    function finish(commit: boolean) {
      events.abort()
      cancel.current = null
      cancelAnimationFrame(frame)
      if (!dragging) return
      list.removeAttribute("data-sorting")
      item.removeAttribute("data-dragging")
      nodes.forEach(node => node.style.removeProperty("translate"))
      if (!commit) list.scrollLeft = initialScroll
      if (commit && from !== to) move(tabs[from].id, tabs[to].id)
    }
    const abort = () => finish(false)
    cancel.current = abort
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return
      x = e.clientX
      if (!dragging) {
        if (Math.abs(x - startX) < 5) return
        // Capture on the strip so releasing a drag cannot click a tab or its close button.
        list.setPointerCapture(pointerId)
        dragging = true
        list.dataset.sorting = ""
        item.dataset.dragging = ""
      }
      preview()
    }, options)
    window.addEventListener("pointerup", e => {
      if (e.pointerId === pointerId) finish(true)
    }, options)
    window.addEventListener("pointercancel", e => {
      if (e.pointerId === pointerId) abort()
    }, options)
    list.addEventListener("lostpointercapture", e => {
      if (e.target === list && e.pointerId === pointerId) abort()
    }, options)
    window.addEventListener("keydown", e => {
      if (dragging && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); abort() }
    }, { ...options, capture: true })
    window.addEventListener("blur", abort, options)
    window.addEventListener("resize", abort, options)
  }
}
