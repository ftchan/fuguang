import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"
import test from "node:test"
import { builtinCoverIds } from "../../packages/core/src/domain/libraryCover"
import { iconNames, iconSource, type IconName } from "../src/services/ink"
import { coverIcons, defaultCoverIcon, inboxCoverIcon } from "../src/services/coverIcons"

test("墨色图标保留内置封面顺序和默认记录封面", () => {
  assert.deepEqual(coverIcons.map(item => item.id), builtinCoverIds.filter(id => id.startsWith("icon-")))
  assert.equal(defaultCoverIcon.id, "icon-record")
  assert.equal(new Set(coverIcons.map(item => item.src)).size, 30)
})

test("通用与知识库图标统一使用本地 Lucide", () => {
  const sources = (Object.keys(iconNames) as IconName[]).map(name => iconSource(name))
  for (const src of new Set([...sources, ...coverIcons.map(item => item.src)])) {
    const svg = readFileSync(new URL(src), "utf8")
    assert.match(src, /\/assets\/lucide\//)
    assert.match(svg, /class="lucide lucide-/u, src)
    assert.match(svg, /viewBox="0 0 24 24"/, src)
    assert.match(svg, /stroke-width="2"/, src)
    assert.doesNotMatch(svg, /href=|<script|<image/i, src)
  }
})

test("侧栏开合使用无箭头的左侧面板", () => {
  assert.equal(iconNames.sidebar, "panel-left")
  assert.match(iconSource("sidebar"), /\/panel-left\.svg$/)
})

test("收件箱使用托盘，普通知识库保留开发图标", () => {
  assert.equal(inboxCoverIcon.src, iconSource("inbox"))
  assert.match(iconSource("inbox"), /\/inbox\.svg$/)
  assert.match(coverIcons.find(icon => icon.id === inboxCoverIcon.id)!.src, /\/code-xml\.svg$/)
})

test("Lucide 线宽统一且 CSS 引用保持本地可用", () => {
  const root = new URL("../src/", import.meta.url)
  const icons = new URL("assets/lucide/", root)
  for (const name of readdirSync(icons).filter(file => file.endsWith(".svg"))) {
    const svg = readFileSync(new URL(name, icons), "utf8")
    assert.match(svg, /stroke-width="2"/, name)
    assert.ok(svg.includes(`class="lucide lucide-${name.slice(0, -4)}"`), name)
  }
  for (const file of readdirSync(root).filter(file => file.endsWith(".css"))) {
    const css = readFileSync(new URL(file, root), "utf8")
    for (const [, path] of css.matchAll(/url\(["']?([.\/]+assets\/[^"')]+\.svg)/g)) {
      assert.match(path, /^\.\/assets\/lucide\//, file)
      assert.ok(readFileSync(new URL(path, root)).length)
    }
  }
})
