import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"

const css = readFileSync(new URL("../src/workbench-theme.css", import.meta.url), "utf8")

function luminance(hex: string) {
  const rgb = hex.length === 3 ? [...hex].map(digit => digit + digit).join("") : hex
  return [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const c = parseInt(rgb.slice(index * 2, index * 2 + 2), 16) / 255
    return sum + weight * (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  }, 0)
}

for (const theme of ["light", "dark"]) {
  test(theme + " 主题的按钮、选中项、表单和焦点对比度", () => {
    const block = css.split("[data-theme=" + theme + "]")[1].split("}")[0]
    const colors = new Map([...block.matchAll(/--([\w-]+):\s*#([\da-f]+);/gi)]
      .map(([, name, hex]) => [name, luminance(hex)] as const))
    // Resolve the semantic aliases shared by the two theme blocks.
    const shared = css.split(":root[data-palette][data-theme] {")[1].split("}")[0]
    for (const [, name, target] of shared.matchAll(/--([\w-]+):\s*var\(--([\w-]+)\);/g)) {
      const value = colors.get(target)
      if (value !== undefined) colors.set(name, value)
    }
    function check(text: string, surface: string, minimum = 4.5) {
      const a = colors.get(text)
      const b = colors.get(surface)
      assert.ok(a !== undefined && b !== undefined)
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      assert.ok(ratio >= minimum, [text, surface, ratio].join(" / "))
    }
    check("foreground", "background")
    check("accent-foreground", "accent")
    check("memo-accent", "memo-soft")
    check("side-text", "workbench-bg")
    check("muted", "surface")
    check("field-placeholder", "field-background")
    check("note-ink", "note-selection")
    check("focus", "background", 3)
  })
}

test("桌面导航使用移动端的主题蓝和强调背景", () => {
  for (const [mode, primary, tint] of [["light", "#127ee2", "#eaf4ff"], ["dark", "#69b6ff", "#203951"]]) {
    const block = css.split("[data-theme=" + mode + "]")[1].split("}")[0]
    assert.ok(block.includes("--accent-primary: " + primary + ";"))
    assert.ok(block.includes("--accent-tint: " + tint + ";"))
  }
  assert.ok(css.includes("--accent: var(--accent-primary);"))
  assert.ok(css.includes("--side-active: var(--accent-tint);"))
  assert.match(css, /\.button--primary:not\(\.button--danger\)\s*\{[^}]*color:\s*var\(--accent-foreground\)/)
})

test("实心主按钮在弹窗、页面和编辑器中使用白字，各状态对比度至少 4.5", () => {
  const block = css.split("}").find(rule => rule.includes(".editor-toolbar .editor-insert-icon") && rule.includes("--accent-foreground:"))!
  for (const selector of [".button--primary", ".primary-wide", ".publish-button", ".note-publish-button", ".access-submit", ".memo-day", ".memo-month-options", ".memo-year-options"]) {
    assert.ok(block.includes(selector), selector)
  }
  assert.match(block, /--accent-foreground: #fff;/)
  for (const name of ["accent", "accent-hover", "accent-pressed"]) {
    const hex = block.split("--" + name + ": #")[1].split(";")[0]
    assert.ok(1.05 / (luminance(hex) + 0.05) >= 4.5)
  }
})
