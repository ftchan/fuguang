import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react"
import type { NodeViewRendererProps } from "@tiptap/core"
import MindElixir from "mind-elixir"
import { branchColors, readMindMap, type MindMap, type Topic } from "../services/mindMap"
import { shortcutLabel } from "../services/shortcuts"
import { saveFile } from "../platform/native"
import { adaptMindMap } from "./mindMapAdapter"
import { bindMapKeys, executeMapCommand, mapShortcuts, treeStats } from "./mindMapKeys"
import { PresenceModal } from "./ModalPresence"

function createMind(host: HTMLDivElement, editable: boolean) {
  return new MindElixir({
    el: host, editable, allowUndo: editable, newTopicName: "新建节点",
    // Own the shortcuts and clipboard boundary. Lake stores a tree, not arbitrary
    // HTML, links or images from an external Mind Elixir clipboard payload.
    keypress: false, contextMenu: false, toolBar: false,
    mouseSelectionButton: 2, alignment: "nodes", scaleMin: 0.02, scaleMax: 4,
    theme: {
      name: "浮光笔记", palette: branchColors,
      cssVar: {
        "--root-radius": "12px", "--main-radius": "8px",
        "--map-padding": "24px", "--main-gap-x": "42px", "--main-gap-y": "20px",
        "--root-color": "var(--map-paper)", "--root-bgcolor": "var(--map-ink)",
        "--main-color": "var(--map-ink)", "--main-bgcolor": "var(--map-paper)",
        "--color": "var(--map-ink)", "--bgcolor": "var(--map-paper)",
        "--selected": "var(--memo-accent)", "--accent-color": "var(--memo-accent)",
      },
    },
  })
}

export function mindMapView({ node, view, getPos }: NodeViewRendererProps) {
  if (node.type.name === "yuCard" && !["board", "preview"].includes(node.attrs.kind)) return
  const map = readMindMap(node.attrs.lakeImage ?? node.attrs.source)
  if (!map) return
  const { data, count } = adaptMindMap(map.value.diagramData.body[0])
  const doc = view.dom.ownerDocument
  const dom = doc.createElement("div")
  dom.className = "yu-card mind-preview"
  dom.dataset.id = node.attrs.id ?? ""
  dom.contentEditable = "false"
  const host = doc.createElement("div")
  host.className = "mind-thumbnail"
  host.inert = true
  const open = doc.createElement("button")
  open.type = "button"
  open.className = "mind-open"
  open.setAttribute("aria-label", `打开思维导图，${data.nodeData.topic}，${count} 个节点`)
  const label = doc.createElement("span"), action = doc.createElement("span")
  label.textContent = `思维导图 · ${count} 个节点`
  action.textContent = view.editable ? "编辑导图 ↗" : "放大查看 ↗"
  open.append(label, action)
  open.onclick = () => {
    if (view.isDestroyed || view.composing) return
    const pos = getPos()
    if (pos == null) return
    const current = view.state.doc.nodeAt(pos)
    if (!current?.eq(node)) return
    view.dom.dispatchEvent(new CustomEvent("yu-card-action", {
      bubbles: true, detail: { type: "mindmap", node: current, pos },
    }))
  }
  dom.append(host, open)
  const mind = createMind(host, false)
  function fit() {
    if (!host.clientWidth || !mind.nodes) return
    host.style.height = Math.max(138, Math.min(380, mind.nodes.offsetHeight)) + "px"
    mind.linkDiv()
    mind.scaleFit()
  }
  const observer = new ResizeObserver(fit)
  void mind.init(data).then(() => {
    if (!mind.nodes) return
    fit()
    observer.observe(host)
  }).catch(() => { host.textContent = data.nodeData.topic })
  return {
    dom,
    stopEvent: (event: Event) => open.contains(event.target as Node),
    ignoreMutation: () => true,
    destroy() { observer.disconnect(); mind.destroy() },
  }
}

function status(mind: MindElixir) {
  return {
    ...treeStats(mind.nodeData),
    selected: !!mind.currentNode,
    branch: !!mind.currentNode?.nodeObj.parent,
    undo: !!mind.historyStack?.canUndo, redo: !!mind.historyStack?.canRedo,
    zoom: Math.round(mind.scaleVal * 100),
  }
}

function positionTopicInput(mind: MindElixir, id: string) {
  // Mind Elixir fires beginEdit before it finishes setting up #input-box.
  // It hides just the label, leaving the original node border behind.
  queueMicrotask(() => {
    const input = mind.nodes?.querySelector<HTMLElement>(":scope > #input-box")
    if (!input) return
    const node = mind.findEle(id)
    const bounds = node.getBoundingClientRect()
    const origin = mind.nodes.getBoundingClientRect()
    // Include the dialog's opening transform and any in-flight canvas zoom.
    const scale = origin.width / parseFloat(getComputedStyle(mind.nodes).width) || mind.scaleVal
    const style = getComputedStyle(node)
    Object.assign(input.style, {
      left: (bounds.left - origin.left) / scale + "px",
      top: (bounds.top - origin.top) / scale + "px",
      margin: "0",
      minWidth: style.width,
      minHeight: style.height,
      fontWeight: style.fontWeight,
    })
    node.style.visibility = "hidden"
    input.addEventListener("blur", () => node.style.removeProperty("visibility"), { once: true })
  })
}

export function MindMapDialog({ map, editing, close, save, notify }: {
  map: MindMap
  editing: boolean
  close(): void
  save(root: Topic): void
  notify(message: string): void
}) {
  const adapter = useMemo(() => adaptMindMap(map.value.diagramData.body[0]), [map])
  const host = useRef<HTMLDivElement>(null)
  const instance = useRef<MindElixir | null>(null)
  const [state, update] = useState<ReturnType<typeof status>>()
  const [help, setHelp] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [failed, setFailed] = useState(false)

  function apply() {
    const mind = instance.current
    if (!mind || !editing || exporting) return
    mind.container.querySelector<HTMLElement>("#input-box")?.blur()
    try {
      save(adapter.restore(mind.nodeData))
    } catch (error) {
      notify(String(error))
    }
  }
  const confirm = useEffectEvent(apply)
  const message = useEffectEvent(notify)
  useLayoutEffect(() => {
    const element = host.current
    if (!element) return
    const mind = createMind(element, editing)
    const resize = new ResizeObserver(() => {
      if (element.clientWidth) { mind.linkDiv(); mind.scaleFit() }
    })
    const sync = () => update(status(mind))
    void mind.init(adapter.data).then(error => {
      if (!mind.container) return
      if (error) throw error
      instance.current = mind
      mind.container.setAttribute("aria-label", "思维导图画布")
      mind.disposable.push(bindMapKeys(mind, confirm, message))
      mind.bus.addListener("scale", sync)
      mind.bus.addListener("operation", operation => {
        if (operation.name === "beginEdit") positionTopicInput(mind, operation.target.id)
        // Clicking a fold toggle can detach the currently selected descendant.
        if (operation.name === "collapseNode" && mind.currentNodes.some(node => !mind.nodes.contains(node))) {
          mind.selectNode(mind.findEle(operation.target.id))
        }
        sync()
      })
      mind.bus.addListener("selectNodes", sync)
      mind.bus.addListener("unselectNodes", sync)
      if (mind.historyStack) mind.disposable.push(mind.historyStack.subscribe(sync))
      mind.scaleFit()
      mind.selectNode(mind.findEle(mind.nodeData.id))
      mind.container.focus({ preventScroll: true })
      resize.observe(element)
      sync()
    }).catch(() => { if (mind.container) setFailed(true) })
    return () => {
      instance.current = null
      resize.disconnect()
      mind.destroy()
    }
  }, [adapter, editing])

  function run(command: Parameters<typeof executeMapCommand>[1]) {
    const mind = instance.current
    if (!mind) return
    mind.container.focus({ preventScroll: true })
    void executeMapCommand(mind, command, notify)
  }
  async function exportImage() {
    const mind = instance.current
    if (!mind || exporting) return
    setExporting(true)
    try {
      const { exportImageBlob } = await import("@mind-elixir/export-mindmap")
      const { offsetWidth: width, offsetHeight: height } = mind.nodes
      const scale = Math.min(2, 8192 / Math.max(width, height), Math.sqrt(16_000_000 / (width * height)))
      const blob = await exportImageBlob(mind, "png", {
        watermarkEnabled: false, scale,
        backgroundColor: getComputedStyle(mind.el).backgroundColor,
        onClone: clone => {
          // The exporter targets pre-v6 <me-tpc> tags. Preserve line breaks
          // on v6 class-based topics even when the PNG uses a fallback font.
          clone.querySelectorAll<HTMLElement>(".me-tpc").forEach(node => {
            node.style.outline = "none"
            const label = node.querySelector<HTMLElement>(".text")
            if (label && parseFloat(node.style.width) < parseFloat(node.style.maxWidth)) {
              label.style.whiteSpace = "pre"
            }
          })
        },
      })
      const title = mind.nodeData.topic.replace(/[\\/:*?"<>|\x00-\x1f]/g, "_").slice(0, 60)
      if (await saveFile((title || "思维导图") + ".png", new Uint8Array(await blob.arrayBuffer()))) notify("导图已导出")
    } catch (e) {
      notify("导图导出失败：" + String(e))
    } finally {
      setExporting(false)
    }
  }
  return <PresenceModal title={editing ? "编辑思维导图" : "思维导图"} className="mind-dialog" width="calc(100vw - 32px)"
    onCancel={close} onOk={apply} okText="确定" confirmLoading={exporting} footer={editing && !failed ? undefined : null}>
    <div className="mind-tools">
      <span>{state?.count ?? adapter.count} 个节点</span>
      {editing && <>
        <button type="button" disabled={!state?.undo} onClick={() => run("undo")}>撤销</button>
        <button type="button" disabled={!state?.redo} onClick={() => run("redo")}>重做</button>
      </>}
      {state?.folded && <button type="button" onClick={() => {
        const mind = instance.current!
        mind.expandNodeAll(mind.findEle(mind.nodeData.id), true)
        mind.scaleFit()
        mind.container.focus()
      }}>全部展开</button>}
      <span className="mind-space"/>
      <button type="button" aria-label="缩小" onClick={() => run("smaller")}>−</button>
      <button type="button" title="原始大小" onClick={() => {
        instance.current?.scale(1)
        instance.current?.container.focus()
      }}>{state?.zoom ?? 100}%</button>
      <button type="button" aria-label="放大" onClick={() => run("larger")}>＋</button>
      <button type="button" onClick={() => run("fit")}>适应窗口</button>
      <button type="button" disabled={!state || exporting} onClick={() => void exportImage()}>导出 PNG</button>
      {editing && <button type="button" aria-expanded={help} onClick={() => {
        setHelp(!help)
        instance.current?.container.focus()
      }}>快捷键</button>}
    </div>
    <div className="mind-workspace">
      <div className="mind-stage" ref={host}/>
      {failed && <p role="alert">导图加载失败，请关闭后重试</p>}
      {help && <aside aria-label="导图快捷键" className="mind-help">
        <div>选择节点<kbd>← ↑ ↓ →</kbd></div>
        {mapShortcuts.map(([id, label, key]) => <div key={id}>{label}<kbd>{id === "delete" ? "Delete / ⌫" : shortcutLabel(key).replace("ArrowUp","↑").replace("ArrowDown","↓")}</kbd></div>)}
        <div>结束输入<kbd>Enter</kbd></div><div>取消输入<kbd>Esc</kbd></div>
      </aside>}
    </div>
    {editing && <div className="mind-tools mind-edit">
      <button type="button" disabled={!state?.selected} onClick={() => run("child")} title="Tab">添加子节点</button>
      <button type="button" disabled={!state?.branch} onClick={() => run("after")} title="Enter">添加同级</button>
      <button type="button" disabled={!state?.branch} onClick={() => run("parent")} title={shortcutLabel("⌘ Enter")}>插入父节点</button>
      <button type="button" disabled={!state?.selected} onClick={() => run("edit")} title="F2">编辑文字</button>
      <button type="button" className="mind-remove" disabled={!state?.branch} onClick={() => run("delete")}>删除分支</button>
      <span>双击编辑文字，拖动节点调整层级</span>
    </div>}
  </PresenceModal>
}
