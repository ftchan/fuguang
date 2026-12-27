// WKWebView can deliver mousedown/up + click without any pointer events.
// React Aria then ignores that click because no press started. Promote only
// completed mouse-only clicks on controls to the usual accessible click path.
export function installWebKitPressFallback(win: Window) {
  let pointerDown = false
  let mouseOnly: Element | null = null
  const control = (event: MouseEvent) => event.target instanceof Element
    ? event.target.closest('[data-react-aria-pressable]')
    : null
  const reset = () => {
    pointerDown = false
    mouseOnly = null
  }
  const pointer = () => {
    pointerDown = true
    mouseOnly = null
  }
  const mouse = (event: MouseEvent) => {
    mouseOnly = !pointerDown && event.button === 0 ? control(event) : null
    pointerDown = false
  }
  const click = (event: MouseEvent) => {
    const button = mouseOnly
    reset()
    if (!button || event.button !== 0 || !event.detail || event.defaultPrevented ||
        control(event) !== button || button.matches(':disabled,[aria-disabled="true"]')) return
    // Keep the original target, modifier keys and user activation. React Aria
    // recognizes a zero-detail MouseEvent as an activation without a pointer.
    event.stopImmediatePropagation()
    event.preventDefault()
    event.target!.dispatchEvent(new MouseEvent('click', {
      bubbles: true, cancelable: true, composed: true, view: win,
      clientX: event.clientX, clientY: event.clientY,
      shiftKey: event.shiftKey, metaKey: event.metaKey, altKey: event.altKey, ctrlKey: event.ctrlKey,
    }))
  }
  win.addEventListener('pointerdown', pointer, true)
  win.addEventListener('pointercancel', reset, true)
  win.addEventListener('mousedown', mouse, true)
  win.addEventListener('click', click, true)
  win.addEventListener('blur', reset)
  return () => {
    win.removeEventListener('pointerdown', pointer, true)
    win.removeEventListener('pointercancel', reset, true)
    win.removeEventListener('mousedown', mouse, true)
    win.removeEventListener('click', click, true)
    win.removeEventListener('blur', reset)
  }
}
