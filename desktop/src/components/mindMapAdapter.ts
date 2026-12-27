import type { MindElixirData, NodeObj } from "mind-elixir"
import { maxDepth, maxTopics, renameTopic, topicText, type Topic } from "../services/mindMap"

// The engine mutates nodes, adds parent pointers and uses IDs in selectors.
// Only pass plain labels and known presentation fields. Keep Lake data separate.
export function adaptMindMap(root: Topic) {
  const originals = new Map<string, { source: Topic; label: string; left: boolean }>()
  const originalIds = new Set<string>()
  function build(source: Topic, depth: number): NodeObj {
    const id = "lake-" + originals.size
    const label = topicText(source)
    const left = source.layout?.quadrant === 2
    originals.set(id, { source, label, left })
    originalIds.add(source.id)
    const node: NodeObj = { id, topic: label }
    if (depth === 1) node.direction = left ? 0 : 1
    const stroke = source.treeEdge?.stroke
    if (typeof stroke === "string" && /^#[a-f\d]{6}$/i.test(stroke)) node.branchColor = stroke
    if (/font-weight:\s*bold/i.test(source.html)) node.style = { fontWeight: "bold" }
    if (source.children) node.children = source.children.map(child => build(child, depth + 1))
    return node
  }
  const nodeData = build(root, 0)
  const data: MindElixirData = { nodeData, direction: nodeData.children?.some(n => n.direction === 0) ? 2 : 1 }
  function restore(tree: NodeObj): Topic {
    const seen = new Set<string>()
    function visit(node: NodeObj, depth: number): Topic {
      if (depth > maxDepth || seen.size >= maxTopics) throw Error("导图最多支持 1,000 个节点、40 层")
      if (!node.id || seen.has(node.id)) throw Error("导图节点标识重复")
      seen.add(node.id)
      const old = originals.get(node.id)
      if (!node.topic.trim() && old?.label !== node.topic) throw Error("请输入节点文字")
      let source = old?.source ?? { id: originalIds.has(node.id) ? crypto.randomUUID() : node.id, html: "" }
      if (old?.label !== node.topic) source = renameTopic(source, node.topic)
      if (depth === 2 && (node.direction === 0) !== (old?.left ?? false)) {
        source = { ...source, layout: { ...source.layout, quadrant: node.direction === 0 ? 2 : 1 } }
      }
      const children = (node.children ?? []).map(child => visit(child, depth + 1))
      // A pure view change (zoom, selection, fold) must leave the original block intact.
      if (children.length !== (source.children?.length ?? 0) ||
          children.some((child, i) => child !== source.children![i])) {
        source = { ...source, children }
      }
      return source
    }
    if (tree.id !== nodeData.id) throw Error("中心主题已变化，无法保存")
    return visit(tree, 1)
  }
  return { data, count: originals.size, restore }
}
