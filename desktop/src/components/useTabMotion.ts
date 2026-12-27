import { useLayoutEffect, useRef, type RefObject } from "react"
import type { WorkspaceTab } from "../services/workspaceTabs"

export function useTabMotion(strip: RefObject<HTMLDivElement | null>, tabs: WorkspaceTab[]) {
  const previous = useRef<HTMLElement[]>([])
  const order = JSON.stringify(tabs.map(tab => tab.id))

  useLayoutEffect(() => {
    const list = strip.current
    if (!list) return
    const before = previous.current
    const current = Array.from(list.children) as HTMLElement[]
    previous.current = current
    if (!before.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return

    const oldNodes = new Set(before)
    const liveNodes = new Set(current)
    const entering = current.filter(node => !oldNodes.has(node))
    if (!entering.length && before.length === current.length) return

    const motion = { duration: 180, easing: "cubic-bezier(.2,.75,.25,1)" }
    const animations = entering.map(node => node.animate([
      { opacity: 0, transform: "translateY(5px)" },
      { opacity: 1, transform: "translateY(0)" },
    ], motion))

    // Keep only a visual copy in the old slot. The actual tab and its focus target are gone.
    const copies: HTMLElement[] = []
    let next: HTMLElement | null = null
    for (const node of before.slice().reverse()) {
      if (liveNodes.has(node)) {
        next = node
        continue
      }
      const copy = node.cloneNode(true) as HTMLElement
      copy.inert = true
      const tab = copy.querySelector("[role=tab]")
      tab?.removeAttribute("id")
      tab?.removeAttribute("aria-selected")
      next = list.insertBefore(copy, next)
      copies.push(copy)
    }
    const gap = parseFloat(getComputedStyle(list).columnGap)
    for (const copy of copies) {
      const end = -(copy.getBoundingClientRect().width + gap)
      const exit = copy.animate([
        { opacity: 1, marginRight: "0px", clipPath: "inset(0)" },
        { opacity: 0, marginRight: end + "px", clipPath: "inset(0 100% 0 0)" },
      ], { ...motion, fill: "forwards" })
      exit.onfinish = () => copy.remove()
      animations.push(exit)
    }
    // Drag hit testing uses the live strip's child indices and final positions.
    const clear = () => {
      animations.forEach(animation => animation.cancel())
      copies.forEach(copy => copy.remove())
    }
    list.addEventListener("pointerdown", clear, { capture: true, once: true })
    return () => {
      list.removeEventListener("pointerdown", clear, true)
      clear()
    }
  }, [strip, order])
}
