import { useState } from "react"
import { Action, SettingSection, Toggle } from "./Design"
import { Input } from "./ui/input"
import { Checkbox } from "./ui/checkbox"
import { repo } from "../services/data"
import { useQuery } from "../services/hooks"
import { localAccess, mcpHttpUrl } from "../services/mcpListener"
import { clientConfig, type ClientFormat } from "../services/mcpConfig"
import type { Grant, McpClient } from "../services/mcpAccess"

const modes = { read: "只读", create: "读取和新建", write: "读写" }
const outcomes = { pending: "待确认", success: "成功", failed: "失败", denied: "已拒绝" }
const empty: Grant = { name: "", mode: "read", libraries: [], memos: false }
type Form = Grant & { id?: string }

export function McpClients({ notify }: { notify(message: string): void }) {
  const [version, refresh] = useState(0)
  const clients = useQuery(localAccess.clients, [version])
  const libraries = useQuery(() => repo.libraries())
  const [form, setForm] = useState<Form>()
  const [issued, setIssued] = useState<{ id: string; key: string }>()
  const [pending, setPending] = useState<{ client: McpClient; action: "重置" | "撤销" }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const locked = busy || !!form || !!pending || !!issued
  function reset() {
    setPending(undefined)
    setForm(undefined)
    setIssued(undefined)
    setError("")
  }
  async function apply() {
    if (busy) return
    setBusy(true)
    setError("")
    try {
      if (form) {
        if (form.id) await localAccess.edit(form.id, form)
        else setIssued(await localAccess.issue(form))
        setForm(undefined)
      } else if (pending) {
        if (pending.action === "撤销") await localAccess.revoke(pending.client.id)
        else setIssued(await localAccess.rotate(pending.client.id))
        setPending(undefined)
      }
      refresh(v => v + 1)
    } catch (e) {
      setError(e instanceof Error ? e.message : "无法保存授权，请重试")
    } finally { setBusy(false) }
  }
  async function copy(format: ClientFormat | "key") {
    if (!issued) return
    try {
      let value: string = issued.key
      if (format !== "key") {
        const url = await mcpHttpUrl()
        if (!url) return notify("请先开启本地 HTTP 服务")
        value = clientConfig(url, issued.key, format)
      }
      await navigator.clipboard.writeText(value)
      notify(format === "key" ? "已复制客户端密钥" : format === "url" ? "已复制客户端专属地址" : "已复制客户端配置")
    } catch { notify("复制失败，请检查剪贴板权限") }
  }
  const libName = (id: string) => libraries.data?.find(l => l.id === id)?.name ?? "不可用的知识库"
  return <>
    <SettingSection title="客户端授权" footnote="每个客户端使用独立密钥。授权包含所选知识库已保存的草稿。原只读地址和临时读写地址仍有全库权限，请勿分发给受限客户端。">
      <div className="setting-row">
        <strong>已授权客户端{clients.data ? " · " + clients.data.length : ""}</strong>
        <Action size="sm" variant="secondary" disabled={locked || !clients.data} onClick={() => setForm(empty)}>添加客户端</Action>
      </div>
      {clients.error && <p className="inline-error">无法加载本机授权</p>}
      {clients.data?.map(client => <div className="mcp-grant" key={client.id}>
        <div className="mcp-grant-line">
          <strong>{client.name}</strong>
          <div className="mcp-actions">
            <Action size="sm" disabled={locked} onClick={() => setForm(client)}>编辑</Action>
            <Action size="sm" disabled={locked} onClick={() => setPending({ client, action: "重置" })}>重置密钥</Action>
            <Action size="sm" disabled={locked} onClick={() => setPending({ client, action: "撤销" })}>撤销</Action>
          </div>
        </div>
        <small>{[modes[client.mode], client.libraries?.map(libName).join("、") ?? "全部知识库", client.memos && "小记", client.id.slice(0, 8)].filter(Boolean).join(" · ")}</small>
      </div>)}
      {form && <div className="mcp-grant">
        <Input className="field-input" aria-label="客户端名称" placeholder="客户端名称" maxLength={64} value={form.name}
          onChange={e => setForm({ ...form, name: e.target.value })} />
        <div className="mcp-grant-line">
          <span>操作权限</span>
          <div className="mcp-actions">{(Object.keys(modes) as Grant["mode"][]).map(mode =>
            <Action key={mode} size="sm" aria-pressed={form.mode === mode} variant={form.mode === mode ? "secondary" : "ghost"}
              onClick={() => setForm({ ...form, mode })}>{modes[mode]}</Action>)}</div>
        </div>
        <div className="mcp-grant-line">全部知识库（含未来新建）<Toggle label="全部知识库" checked={form.libraries === null}
          onChange={on => setForm({ ...form, libraries: on ? null : [] })} /></div>
        {form.libraries !== null && <div className="mcp-grant-libraries">
          {libraries.error && <small>无法读取知识库</small>}
          {libraries.data?.length === 0 && <small>暂无知识库</small>}
          {libraries.data?.map(lib => <Checkbox key={lib.id} aria-label={lib.name} checked={form.libraries?.includes(lib.id)}
            onCheckedChange={on => setForm({ ...form, libraries: on ? [...(form.libraries ?? []), lib.id] : (form.libraries ?? []).filter(id => id !== lib.id) })}>
            <span>{lib.name}</span>
          </Checkbox>)}
        </div>}
        <div className="mcp-grant-line">允许访问小记<Toggle label="允许访问小记" checked={form.memos} onChange={memos => setForm({ ...form, memos })} /></div>
        {form.mode !== "read" && <small>新建笔记仅保存为草稿。{form.mode === "write" && "允许追加和整体替换正文。"}{form.libraries === null && "可新建知识库。"}{form.memos && "小记会直接提交正式版本。"}</small>}
        <div className="mcp-actions"><Action size="sm" disabled={busy} onClick={reset}>取消</Action>
          <Action size="sm" variant="default" disabled={busy} onClick={apply}>{form.id ? "保存授权" : "生成密钥"}</Action></div>
      </div>}
      {pending && <div className="mcp-grant">
        <span>确认{pending.action}「{pending.client.name}」的密钥？旧密钥将立即失效。</span>
        <div className="mcp-actions"><Action size="sm" disabled={busy} onClick={reset}>取消</Action>
          <Action size="sm" variant="destructive" disabled={busy} onClick={apply}>确认{pending.action}</Action></div>
      </div>}
      {issued && <div className="mcp-grant" role="status">
        <strong>密钥已生成，请现在复制</strong>
        <small>关闭后无法再次查看。HTTP 客户端使用专属地址，stdio 使用环境变量 YUMO_MCP_KEY。</small>
        <div className="mcp-actions">
          <Action size="sm" variant="secondary" onClick={() => copy("url")}>复制专属地址</Action>
          <Action size="sm" variant="secondary" onClick={() => copy("key")}>复制密钥</Action>
        </div>
        <small>以下 HTTP 配置含密钥，请仅保存在本机私有配置中。</small>
        <div className="mcp-actions">
          <Action size="sm" variant="secondary" onClick={() => copy("codex")}>复制 Codex 配置</Action>
          <Action size="sm" variant="secondary" onClick={() => copy("claude")}>复制 Claude Code 配置</Action>
          <Action size="sm" onClick={reset}>完成</Action>
        </div>
      </div>}
      {error && <p role="alert" className="inline-error">{error}</p>}
    </SettingSection>
    <AuditLog />
  </>
}

function AuditLog() {
  const [open, setOpen] = useState(false)
  const [before, setBefore] = useState<number>()
  const [version, refresh] = useState(0)
  const log = useQuery(() => open ? localAccess.recent(before) : Promise.resolve([]), [open, before, version])
  return <SettingSection title="操作日志" footnote="本机保留最近 1,000 条外部工具调用，不记录正文、搜索词和密钥。">
    <div className="setting-row">
      <strong>外部客户端调用</strong>
      <div className="mcp-actions">
        {open && <Action size="sm" onClick={() => { setBefore(undefined); refresh(v => v + 1) }}>刷新至最新</Action>}
        <Action size="sm" aria-expanded={open} onClick={() => { setBefore(undefined); setOpen(!open) }}>{open ? "收起" : "查看日志"}</Action>
      </div>
    </div>
    {open && <div className="mcp-log" key={before}>
      {log.error && <p className="inline-error">无法加载操作日志</p>}
      {log.data?.length === 0 && <small>暂无更多记录</small>}
      {log.data?.map(row => <div className="mcp-grant" key={row.id}>
        <div className="mcp-grant-line"><strong>{row.label} · {row.tool}</strong><span>{outcomes[row.status]}</span></div>
        <small>{new Date(row.time).toLocaleString()} · {row.transport} · {row.client.slice(0, 8)}</small>
        {row.target && <small>目标 {row.target}{row.revision !== null && " · 版本 " + row.revision}</small>}
      </div>)}
      {log.data?.length === 20 && <Action size="sm" onClick={() => setBefore(log.data?.at(-1)?.id)}>更早记录</Action>}
    </div>}
  </SettingSection>
}
