// Build ranges from local calendar boundaries, including short and long DST days.
export function monthStart(date: Date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth() + offset, 1)
}

export function dayRange(date: Date) {
  const year = date.getFullYear(), month = date.getMonth(), day = date.getDate()
  return [new Date(year, month, day).getTime(), new Date(year, month, day + 1).getTime()] as const
}

export function calendarDays(month: Date) {
  const first = monthStart(month)
  const padding = (first.getDay() + 6) % 7
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0)
  const size = Math.ceil((padding + last.getDate()) / 7) * 7
  return Array.from({ length: size }, (_, i) =>
    new Date(first.getFullYear(), first.getMonth(), 1 - padding + i))
}

export function memoTime(time: number, today: Date) {
  const date = new Date(time)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const year = date.getFullYear() === today.getFullYear() ? "" : date.getFullYear() + " 年 "
  const day = date.toDateString() === today.toDateString() ? "今天"
    : date.toDateString() === yesterday.toDateString() ? "昨天"
    : year + (date.getMonth() + 1) + " 月 " + date.getDate() + " 日"
  return day + "  " + String(date.getHours()).padStart(2, "0") + ":" + String(date.getMinutes()).padStart(2, "0")
}
