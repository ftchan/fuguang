import { test } from "node:test"
import assert from "node:assert/strict"
import { calendarDays, dayRange, memoTime, monthStart } from "../src/services/memoCalendar"

test("月历从周一到周日，支持闰月、六周及跨年", () => {
  const feb = calendarDays(new Date(2024,1,1))
  assert.equal(feb[0].getDay(),1)
  assert.equal(feb.at(-1)?.getDay(),0)
  assert.equal(feb.filter(d=>d.getMonth() === 1).length,29)
  assert.equal(calendarDays(new Date(2026,2,1)).length,42)
  assert.deepEqual(monthStart(new Date(2026,11,31),1),new Date(2027,0,1))
})
test("卡片和过滤日期按本地日界线计算", () => {
  const today = new Date(2026,0,1,20,15)
  assert.deepEqual(dayRange(today),[+new Date(2026,0,1),+new Date(2026,0,2)])
  assert.equal(memoTime(+today,today),"今天  20:15")
  assert.equal(memoTime(+new Date(2025,11,31,23,59),today),"昨天  23:59")
  assert.equal(memoTime(+new Date(2025,11,30,8,4),today),"2025 年 12 月 30 日  08:04")
})
