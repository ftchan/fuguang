const dateTime = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", hourCycle: "h23",
})
const calendarDate = new Intl.DateTimeFormat("zh-CN", {
  year: "numeric", month: "long", day: "numeric",
})

export const documentDate = (timestamp: number) => dateTime.format(timestamp)
export const documentDay = (timestamp: number) => calendarDate.format(timestamp)

const two = (value: number) => String(value).padStart(2, "0")

export function listDate(timestamp: number, today: Date, dayOnly = false) {
  const date = new Date(timestamp)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  const day = date.toDateString()
  const relative = day === today.toDateString() ? "今天" : day === yesterday.toDateString() ? "昨天" : ""
  if (relative) return dayOnly ? relative : `${relative} ${two(date.getHours())}:${two(date.getMinutes())}`
  const year = date.getFullYear() === today.getFullYear() ? "" : date.getFullYear() + "/"
  return year + two(date.getMonth() + 1) + "/" + two(date.getDate())
}
