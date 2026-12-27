import { useLayoutEffect, useRef, useState } from "react"
import { AI_DEFAULT_WIDTH, AI_MIN_WIDTH, AI_WIDTH_KEY, aiListWidth, aiWidthLimit } from "../services/aiPane"

// Keep a narrow window's temporary clamp separate from the user's saved width.
export function AiPaneDivider() {
  const handle = useRef<HTMLDivElement>(null)
  const drag = useRef<{ id: number; x: number; start: number } | null>(null)
  const [preferred, setPreferred] = useState(() => Number(localStorage.getItem(AI_WIDTH_KEY)) || AI_DEFAULT_WIDTH)
  const [preview, setPreview] = useState<number>()
  const [limit, setLimit] = useState(400)
  const width = aiListWidth(preview ?? preferred, limit)

  useLayoutEffect(() => {
    const pane = handle.current!.parentElement!
    const measure = () => {
      if (pane.clientWidth) setLimit(aiWidthLimit(pane.clientWidth))
      else cancel()
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(pane)
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    handle.current!.parentElement!.style.setProperty("--ai-list-width", width + "px")
  }, [width])

  function cancel() {
    drag.current = null
    setPreview(undefined)
  }
  function commit(requested: number) {
    const value = aiListWidth(requested, limit)
    cancel()
    setPreferred(value)
    localStorage.setItem(AI_WIDTH_KEY, String(value))
  }
  return <div ref={handle} className={preview === undefined ? "ai-resize-handle" : "ai-resize-handle dragging"}
    role="separator" tabIndex={0} aria-label="调整 AI 对话列表宽度" aria-orientation="vertical"
    aria-valuemin={AI_MIN_WIDTH} aria-valuemax={limit} aria-valuenow={width} aria-valuetext={width + " 像素"}
    onPointerDown={event => {
      if (event.button !== 0 || drag.current) return
      event.preventDefault()
      event.currentTarget.setPointerCapture(event.pointerId)
      drag.current = { id: event.pointerId, x: event.clientX, start: width }
      setPreview(width)
    }}
    onPointerMove={event => {
      const move = drag.current
      if (move?.id === event.pointerId) setPreview(move.start + event.clientX - move.x)
    }}
    onPointerUp={event => {
      const move = drag.current
      if (move?.id !== event.pointerId) return
      if (move.x === event.clientX) cancel()
      else commit(move.start + event.clientX - move.x)
    }}
    onLostPointerCapture={cancel} onPointerCancel={cancel}
    onKeyDown={event => {
      const next = { ArrowLeft: width - 16, ArrowRight: width + 16, Home: AI_MIN_WIDTH, End: limit }[event.key]
      if (next === undefined || drag.current) return
      event.preventDefault()
      commit(next)
    }}/>
}
