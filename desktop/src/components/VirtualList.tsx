import { ScrollArea } from "./ui/scroll-area"
import { useLayoutEffect, useRef, type ReactNode } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
export function VirtualList<T>({
  items,
  row,
  height = 56,
  id,
  gap = 0,
  viewportOffset = 250,
  padding = 8,
  revealIndex = -1,
  revealRequest,
}: {
  items: T[]
  row(item: T, index: number): ReactNode
  height?: number
  viewportOffset?: number
  gap?: number
  padding?: number
  revealIndex?: number
  revealRequest?: number
  id(item: T): string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const virtual = useVirtualizer({
    count: items.length,
    getScrollElement: () => ref.current,
    estimateSize: () => height,
    getItemKey: (i) => id(items[i]),
    overscan: 8,
    gap,
    paddingStart: padding,
    paddingEnd: padding,
  })
  const lastReveal = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (revealIndex < 0 || !revealRequest || lastReveal.current === revealRequest) return
    lastReveal.current = revealRequest
    virtual.scrollToIndex(revealIndex, { align: "auto" })
  }, [virtual, revealIndex, revealRequest])
  return (
    <ScrollArea
      viewportRef={ref}
      className="virtual-scroll"
      style={{
        height: `min(${Math.max(height, virtual.getTotalSize())}px,calc(100vh - ${viewportOffset}px))`,
      }}
    >
      <div style={{ height: virtual.getTotalSize(), position: "relative" }}>
        {virtual.getVirtualItems().map((item) => (
          <div
            className="virtual-row"
            key={item.key}
            data-index={item.index}
            ref={virtual.measureElement}
            style={{ transform: `translateY(${item.start}px)` }}
          >
            {row(items[item.index], item.index)}
          </div>
        ))}
      </div>
    </ScrollArea>
  )
}
