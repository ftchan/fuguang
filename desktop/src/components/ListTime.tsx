import { createContext, useContext, useEffect, useState, type ReactNode } from "react"
import { documentDate, listDate } from "../services/documentDate"

const Today = createContext(new Date())

// Use one local-midnight clock for all mounted lists, including after sleep.
export function ListClock({ children }: { children: ReactNode }) {
  const [today, setToday] = useState(() => new Date())
  useEffect(() => {
    let timer: number
    function refresh() {
      window.clearTimeout(timer)
      const now = new Date()
      setToday(day => day.toDateString() === now.toDateString() ? day : now)
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timer = window.setTimeout(refresh, next.getTime() - now.getTime())
    }
    refresh()
    window.addEventListener("focus", refresh)
    document.addEventListener("visibilitychange", refresh)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("focus", refresh)
      document.removeEventListener("visibilitychange", refresh)
    }
  }, [])
  return <Today.Provider value={today}>{children}</Today.Provider>
}

const weekday = new Intl.DateTimeFormat("zh-CN", { weekday: "long" })

export function useToday() { return useContext(Today) }

export function TodayLabel() {
  const today = useContext(Today)
  return <time>{today.getMonth() + 1}月{today.getDate()}日 <span>{weekday.format(today)}</span></time>
}

export function ListTime({ value, dayOnly }: { value: number; dayOnly?: boolean }) {
  const today = useContext(Today)
  const label = listDate(value, today, dayOnly)
  const date = new Date(value)
  return <time className="list-time" dateTime={new Date(value).toISOString()} title={documentDate(value)}>
    {dayOnly && (label === "今天" || label === "昨天")
      ? `${label} · ${date.getMonth() + 1}月${date.getDate()}日`
      : label}
  </time>
}
