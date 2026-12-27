// Keep Lake's opaque style, layout and version fields when changing one branch.
export type Topic = {
  id: string
  html: string
  type?: string
  children?: Topic[]
  layout?: { quadrant?: number }
  treeEdge?: { stroke?: string }
}

export type MindMap = {
  name: "board"
  value: {
    id: string
    diagramData: { head?: object; body: [Topic] }
    search?: string
    src?: string | null
  }
}

export const branchColors = ["#6F81DB", "#52B5A5", "#A287E1", "#DCA64B", "#DB8191", "#78AC61"]
export const maxTopics = 1000
export const maxDepth = 40

export function readMindMap(source: unknown): MindMap | undefined {
  if (typeof source !== "string" || !source) return
  try {
    const map = JSON.parse(source)
    const body = map?.value?.diagramData?.body
    // Do not discard unrelated objects from mixed boards.
    if (map.name !== "board" || !Array.isArray(body) || body.length !== 1 || body[0]?.type !== "mindmap") return
    const ids = new Set<string>()
    function valid(node: Topic, depth: number): boolean {
      if (!node || typeof node.id !== "string" || !node.id || ids.has(node.id) ||
          ids.size >= maxTopics || depth > maxDepth || typeof node.html !== "string") return false
      ids.add(node.id)
      return node.children === undefined || (Array.isArray(node.children) && node.children.every(child => valid(child, depth + 1)))
    }
    return valid(body[0], 1) ? map : undefined
  } catch {
    return
  }
}

export function newTopic(html: string): Topic {
  return { id: crypto.randomUUID(), html, children: [] }
}

export function newMindMap(): MindMap {
  const root = { ...newTopic("中心主题"), type: "mindmap" }
  return {
    name: "board",
    value: { id: crypto.randomUUID(), diagramData: { head: { version: "2.0.0", theme: { name: "default" } }, body: [root] } },
  }
}

// Parse in an inert template. Never mount Lake markup or copy its attributes to SVG.
export function topicText(topic: Topic): string {
  if (!/[<&]/.test(topic.html)) return topic.html
  const template = document.createElement("template")
  template.innerHTML = topic.html
  template.content.querySelectorAll("script,style,iframe,object").forEach(el => el.remove())
  template.content.querySelectorAll("br").forEach(el => el.replaceWith("\n"))
  return template.content.textContent ?? ""
}

export function renameTopic(topic: Topic, text: string): Topic {
  const html = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  return { ...topic, html }
}

export function mapAttributes(map: MindMap, root = map.value.diagramData.body[0]) {
  const outline: string[] = []
  function collect(node: Topic, depth: number) {
    outline.push("  ".repeat(depth) + "- " + topicText(node))
    node.children?.forEach(child => collect(child, depth + 1))
  }
  collect(root, 0)
  const detail = outline.join("\n")
  const value = root === map.value.diagramData.body[0] ? map.value : {
    ...map.value, src: null, search: detail, diagramData: { ...map.value.diagramData, body: [root] },
  }
  return { kind: "board", label: "思维导图", detail, source: JSON.stringify({ ...map, value }) }
}
