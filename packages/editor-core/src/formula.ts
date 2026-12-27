import katex from "katex"

export function renderFormula(element: HTMLElement, source: string, displayMode: boolean) {
  katex.render(source, element, {
    displayMode,
    throwOnError: true,
    trust: false,
    maxSize: 20,
    maxExpand: 500,
  })
}
