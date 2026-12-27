import { Action, Icon } from "./Design"
import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useToday } from "./ListTime"
import { calendarDays, monthStart } from "../services/memoCalendar"
import { documentDay } from "../services/documentDate"

export function MemoCalendar({ month, day, times, onMonth, onDay }: {
  month: Date
  day: Date | null
  times: number[]
  onMonth(value: Date | null): void
  onDay(value: Date | null): void
}) {
  const today = useToday()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [pickerClosing, setPickerClosing] = useState(false)
  const pickerCloseTimer = useRef<number | undefined>(undefined)
  const closePicker = () => {
    if (!pickerOpen) return
    setPickerClosing(true)
    window.clearTimeout(pickerCloseTimer.current)
    pickerCloseTimer.current = window.setTimeout(() => { setPickerOpen(false); setPickerClosing(false) }, 180)
  }
  const [pickerMode, setPickerMode] = useState<"year" | "month">("year")
  const pickerRef = useRef<HTMLDivElement>(null)
  const [pickerPosition, setPickerPosition] = useState<{ top: number; left: number }>()
  useLayoutEffect(() => {
    if (!pickerOpen || !pickerRef.current) return
    const rect = pickerRef.current.getBoundingClientRect()
    setPickerPosition({ top: rect.bottom + 6, left: rect.left })
  }, [pickerOpen])
  useEffect(() => {
    if (pickerMode === "year") setYearCenter(month.getFullYear())
  }, [month, pickerMode])
  useEffect(() => {
    if (!pickerOpen) return
    const closeOutside = (event: PointerEvent) => {
      if (!pickerRef.current?.contains(event.target as Node)) closePicker()
    }
    const closeWithEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePicker()
    }
    document.addEventListener("pointerdown", closeOutside)
    document.addEventListener("keydown", closeWithEscape)
    return () => {
      document.removeEventListener("pointerdown", closeOutside)
      document.removeEventListener("keydown", closeWithEscape)
    }
  }, [pickerOpen])
  const [yearCenter, setYearCenter] = useState(month.getFullYear())
  const years = Array.from({ length: 9 }, (_, index) => yearCenter - 4 + index)
  const marked = new Set(times.map(time => new Date(time).toDateString()))
  return <section aria-label="小记日历" className="memo-calendar">
    <div className="memo-month">
      <div className="memo-month-picker" ref={pickerRef}>
        <Action label="选择年月" title="选择年月" aria-expanded={pickerOpen} onClick={() => { setYearCenter(month.getFullYear()); setPickerMode("year"); if (pickerOpen) closePicker(); else { setPickerClosing(false); setPickerOpen(true) } }}>
          {month.getFullYear()} 年 {month.getMonth() + 1} 月
        </Action>
        {pickerOpen && <div className="memo-month-popover" data-closing={pickerClosing || undefined} style={pickerPosition} role="dialog" aria-label="选择年月">
          {pickerMode === "year" ? <>
            <div className="memo-year-picker">
              <button type="button" aria-label="更早的年份" onClick={() => setYearCenter(value => value - 9)}>‹</button>
              <strong>{yearCenter - 4}–{yearCenter + 4}</strong>
              <button type="button" aria-label="更晚的年份" onClick={() => setYearCenter(value => value + 9)}>›</button>
            </div>
            <div className="memo-year-options" aria-label="年份">
              {years.map(year => <button key={year} type="button" aria-pressed={month.getFullYear() === year}
                onClick={() => { onMonth(new Date(year, month.getMonth(), 1)); setPickerMode("month") }}>{year}</button>)}
            </div>
          </> : <>
            <div className="memo-month-picker-title">
              <button type="button" aria-label="返回年份选择" onClick={() => setPickerMode("year")}>‹</button>
              <strong>{month.getFullYear()} 年</strong>
              <button type="button" aria-label="下一年" onClick={() => onMonth(new Date(month.getFullYear() + 1, month.getMonth(), 1))}>›</button>
            </div>
            <div className="memo-month-options" aria-label="月份">
              {Array.from({ length: 12 }, (_, index) => <button key={index} type="button" aria-pressed={month.getMonth() === index}
                onClick={() => { onMonth(new Date(month.getFullYear(), index, 1)); closePicker() }}>
                {index + 1} 月
              </button>)}
            </div>
          </>}
          <button type="button" className="memo-today-button" onClick={() => { onMonth(null); closePicker() }}>回到本月</button>
        </div>}
      </div>
      <Action label="上个月" onClick={() => onMonth(monthStart(month, -1))}><Icon name="chevron" size={15}/></Action>
      <Action label="下个月" onClick={() => onMonth(monthStart(month, 1))}><Icon name="chevron" size={15}/></Action>
    </div>
    <div className="memo-days">
      {Array.from("一二三四五六日", weekday => <span key={weekday}>{weekday}</span>)}
      {calendarDays(month).map(date => {
        const key = date.toDateString()
        const selected = key === day?.toDateString()
        const outside = date.getMonth() !== month.getMonth()
        const markedDay = marked.has(key)
        return <button key={key} type="button" className="memo-day" data-outside={outside} data-marked={markedDay}
          aria-pressed={selected} aria-current={key === today.toDateString() ? "date" : undefined}
          aria-label={documentDay(date.getTime()) + (markedDay ? "，有小记" : "")}
          onClick={() => {
            if (outside) onMonth(monthStart(date))
            onDay(selected ? null : date)
          }}>{date.getDate()}</button>
      })}
    </div>
  </section>
}
