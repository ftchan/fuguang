import assert from "node:assert/strict"
import { test } from "node:test"
import { documentDate, documentDay, listDate } from "../src/services/documentDate"

test("local dates include the year across midnight on New Year's Day", () => {
  const midnight = new Date(2026, 0, 1).getTime()
  assert.equal(documentDate(midnight - 1), "2025/12/31 23:59")
  assert.equal(documentDate(midnight), "2026/01/01 00:00")
  assert.equal(documentDay(midnight - 1), "2025年12月31日")
  assert.equal(documentDay(midnight), "2026年1月1日")
})


test("列表按本地日历显示今天、昨天、当年及跨年日期", () => {
  const now = new Date(2026, 0, 1, 18)
  assert.equal(listDate(+new Date(2026, 0, 1, 7, 4), now), "今天 07:04")
  assert.equal(listDate(+new Date(2025, 11, 31, 23, 59), now), "昨天 23:59")
  assert.equal(listDate(+new Date(2025, 11, 30, 23, 59), now), "2025/12/30")
  assert.equal(listDate(+now, now, true), "今天")
  assert.equal(listDate(+now, new Date(2026, 2, 1)), "01/01")
})
