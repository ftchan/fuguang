import { readFileSync } from "node:fs"
import assert from "node:assert/strict"
import test from "node:test"
import { fontLicenses, fontNotice, fontPlans } from "../../packages/design-tokens/src/fontPlans.ts"

const root = new URL("../../packages/design-tokens/src/", import.meta.url)
test("字体声明和离线协议保留原文", () => {
  assert.match(fontNotice, /使用 HarmonyOS Sans/)
  for (const [name, file] of Object.entries({
    "HarmonyOS Sans": "HarmonyOS", "思源黑体": "Source", Inter: "Inter", "JetBrains Mono": "Mono"
  })) {
    const original = readFileSync(new URL("fonts/plans/" + file + "-LICENSE.txt", root), "utf8")
    assert.equal(fontLicenses[name].replaceAll("\r\n", "\n"), original.replaceAll("\r\n", "\n"))
  }
})
test("两套方案使用本地字体，鸿蒙为默认", () => {
  const css = readFileSync(new URL("fonts.css", root), "utf8")
  assert.match(css, /--app-font: var\(--plan-harmony\)/)
  for (const {id} of fontPlans) assert.ok(css.includes("--plan-" + id + ":"))
  const urls = [...css.matchAll(/url\('([^']+)'\)/g)]
  assert.equal(urls.length, 8)
  for (const [, path] of urls) {
    const bytes = readFileSync(new URL(path, root))
    assert.ok([0x00010000, 0x4f54544f].includes(bytes.readUInt32BE()), path)
  }
})
