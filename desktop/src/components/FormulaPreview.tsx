import React, { useLayoutEffect, useRef } from "react"
import { renderFormula } from "@yumo/editor-core/formula.ts"

export function FormulaPreview({ source }: { source: string }) {
  const output = useRef<HTMLDivElement>(null)
  const latex = source.trim()
  useLayoutEffect(() => {
    const element = output.current!
    element.scrollLeft = 0
    element.removeAttribute("data-error")
    if (!latex) {
      element.textContent = "输入 LaTeX 代码后，公式会显示在这里"
      return
    }
    try {
      renderFormula(element, latex, true)
    } catch {
      element.dataset.error = "true"
      element.textContent = "暂时无法预览，请检查公式命令和括号是否完整"
    }
  }, [latex])

  return (
    <section className="formula-preview">
      <span>预览</span>
      <div className="formula-output" ref={output} role="status" aria-label="公式预览" />
    </section>
  )
}
