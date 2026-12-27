// Keep the plugin-owned details element and its keyboard/preview handlers.
// Its new containing block starts at the title, independent of wrapped metadata.
export function mountNoteOutline(page: HTMLElement, panel: HTMLDetailsElement) {
  const slot = page.querySelector<HTMLElement>(".note-outline-slot")
  const parent = panel.parentElement
  if (!slot || !parent) return
  slot.append(panel)

  let floating = false
  let wideOpen = panel.open
  const resize = (width: number) => {
    // 760px text, two 52px gutters, 220px outline and 20px outer edge.
    const next = width < 1104
    if (next === floating) return
    if (next) wideOpen = panel.open
    floating = next
    slot.toggleAttribute("data-floating", floating)
    if (floating && panel.open) {
      // Only manual collapse should suppress the next hover preview.
      panel.addEventListener("toggle", allowPreview, { once: true })
    }
    panel.open = !floating && wideOpen
  }
  function allowPreview() {
    const summary = panel.querySelector("summary")
    if (summary && summary !== document.activeElement) summary.removeAttribute("data-preview-blocked")
  }
  resize(page.clientWidth)
  const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width))
  observer.observe(page)

  function dismiss(event: Event) {
    if (!floating || !panel.open) return
    const target = event.target as Element
    if (!panel.contains(target) || (event.type === "click" && target.closest("nav button"))) panel.open = false
  }
  function onKey(event: KeyboardEvent) {
    if (floating && panel.open && event.key === "Escape") {
      panel.open = false
      panel.querySelector("summary")?.focus({ preventScroll: true })
      event.stopPropagation()
    }
  }
  document.addEventListener("pointerdown", dismiss, true)
  panel.addEventListener("click", dismiss)
  panel.addEventListener("keydown", onKey)
  return () => {
    observer.disconnect()
    panel.removeEventListener("toggle", allowPreview)
    document.removeEventListener("pointerdown", dismiss, true)
    panel.removeEventListener("click", dismiss)
    panel.removeEventListener("keydown", onKey)
    if (panel.parentElement === slot) {
      if (floating) panel.open = wideOpen
      parent.prepend(panel)
    }
  }
}
