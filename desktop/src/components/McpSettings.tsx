import { useEffect, useState } from "react"
import { Action, Icon, SettingSection, Toggle } from "./Design"
import { Input } from "./ui/input"
import { McpClients } from "./McpClients"
import { isTauri, saveFile } from "../platform/native"
import { changed } from "../services/data"
import { useQuery } from "../services/hooks"
import { mcpHttpUrl, mcpWriteUrl, setMcpHttp } from "../services/mcpListener"
import { loadMcpEnabled, saveMcpEnabled, TOOL_DISPLAY_NAMES } from "../services/ai"
import { loadAiWriteEnabled, saveAiWriteEnabled } from "../services/aiWrite"
import { KNOWLEDGE_API_TOOLS } from "../services/knowledgeApi"

const mcpCommand = "npm run --silent mcp:notes"

export function McpSettings({ notify }: { notify(message: string): void }) {
  const enabled = useQuery(loadMcpEnabled)
  const writes = useQuery(loadAiWriteEnabled)
  const [saving, setSaving] = useState(false)
  async function update(value: boolean, save = saveMcpEnabled) {
    if (saving) return
    setSaving(true)
    try {
      await save(value)
      changed()
    } catch {
      notify("无法保存笔记 MCP 设置，请重试")
    } finally {
      setSaving(false)
    }
  }
  const [exporting, setExporting] = useState(false)
  async function exportSkill() {
    if (exporting) return
    setExporting(true)
    try {
      const { skillArchive } = await import("../services/skillArchive")
      if (await saveFile("yumo-knowledge-api.zip", skillArchive())) notify("已导出浮光笔记 Skill")
    } catch {
      notify("导出 Skill 失败，请检查保存位置")
    } finally {
      setExporting(false)
    }
  }
  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(mcpCommand)
      notify("已复制启动命令")
    } catch {
      notify("复制失败，请检查剪贴板权限")
    }
  }
  return (
    <>
      <SettingSection title="内置 AI" footnote="检索范围包括所有知识库、小记和已保存的草稿，结果会发送给当前模型。写入前逐项确认，笔记保存为草稿，小记直接提交。">
        <div className="setting-row">
          <strong>允许 AI 检索本地资料</strong>
          {enabled.data !== undefined
            ? <Toggle label="允许 AI 检索本地资料" checked={enabled.data} disabled={saving} onChange={value => update(value)} />
            : <span>{enabled.error ? "读取设置失败" : "正在读取…"}</span>}
        </div>
        <div className="setting-row">
          <strong>允许 AI 请求写入</strong>
          <Toggle label="允许 AI 请求写入" checked={!!enabled.data && !!writes.data}
            disabled={!enabled.data || saving || writes.data === undefined}
            onChange={value => update(value, saveAiWriteEnabled)} />
        </div>
        {writes.error && <p className="inline-error">无法读取写入设置</p>}
      </SettingSection>
      <McpHttpSettings notify={notify} />
      {isTauri() && <>
        <SettingSection title="浮光笔记 Skill" footnote="解压后将整个技能目录放入项目的 .agents/skills/（Codex）或 .claude/skills/（Claude Code）。接入说明在 references/connect.md，压缩包不含密钥。">
          <div className="setting-row">
            <strong>yumo-knowledge-api</strong>
            <Action size="sm" variant="secondary" disabled={exporting} onClick={exportSkill}>导出 Skill</Action>
          </div>
        </SettingSection>
        <McpClients notify={notify} />
      </>}
      <SettingSection title="外部客户端 · stdio" footnote="请使用 Node.js 24，在已安装依赖的浮光笔记项目根目录运行启动命令。用 YUMO_MCP_KEY 指定客户端密钥。未设置时默认全库只读，YUMO_MCP_WRITE=1 会开启全库读写。">
        <div className="setting-row"><strong>服务名称</strong><code>yuji-notes</code></div>
        <div className="setting-row"><strong>MCP 接口</strong><span>标准输入输出（stdio）</span></div>
        <div className="setting-row"><strong>监听端口</strong><span>无（不使用网络连接）</span></div>
        <Action className="setting-row" onClick={copyCommand} aria-label="复制 MCP 启动命令" title="复制启动命令">
          <strong>启动命令</strong><span className="mcp-command"><code>{mcpCommand}</code><Icon name="copy" size={15} /></span>
        </Action>
      </SettingSection>
      <SettingSection title="只读工具">
        {KNOWLEDGE_API_TOOLS.map(({ name }) => (
          <div className="setting-row" key={name}><strong>{TOOL_DISPLAY_NAMES[name] ?? name}</strong><code>{name}</code></div>
        ))}
      </SettingSection>
    </>
  )
}

const portPreference = "yuji-mcp-http-port"

function McpHttpSettings({ notify }: { notify(message: string): void }) {
  const [url, setUrl] = useState<string | null>()
  const [writeUrl, setWriteUrl] = useState<string | null>(null)
  const [port, setPort] = useState(() => localStorage.getItem(portPreference) || "17890")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const activePort = url ? new URL(url).port || "80" : null
  const valid = /^\d{1,5}$/.test(port) && Number(port) >= 1 && Number(port) <= 65535

  useEffect(() => {
    let mounted = true
    Promise.all([mcpHttpUrl(), mcpWriteUrl()]).then(([current, writable]) => {
      if (!mounted) return
      setWriteUrl(writable)
      setUrl(current)
      if (current) setPort(new URL(current).port || "80")
    }, () => { if (mounted) setError("无法读取本地 HTTP 服务状态") })
    return () => { mounted = false }
  }, [])

  async function configure(on: boolean) {
    if (busy || url === undefined || (on && !valid)) return
    setBusy(true)
    setError("")
    try {
      await setMcpHttp(on ? Number(port) : null)
      setWriteUrl(null)
      setUrl(await mcpHttpUrl())
      if (on) {
        const saved = String(Number(port))
        setPort(saved)
        localStorage.setItem(portPreference, saved)
      }
    } catch (e) {
      setError(String(e))
    } finally {
      setBusy(false)
    }
  }

  async function toggleWrite(enabled: boolean) {
    if (busy || !url) return
    setBusy(true)
    setError("")
    try {
      setWriteUrl(await mcpWriteUrl(enabled))
    } catch {
      setError("无法更新写入权限，请检查 HTTP 服务状态")
    } finally {
      setBusy(false)
    }
  }

  async function copyUrl(address: string | null | undefined) {
    if (!address) return
    try {
      await navigator.clipboard.writeText(address)
      notify("已复制完整 MCP 接口地址")
    } catch {
      notify("复制失败，请检查剪贴板权限")
    }
  }

  return (
    <SettingSection title="本地 HTTP 服务" footnote="仅监听本机，退出浮光笔记后关闭。使用 Streamable HTTP 连接。完整地址包含访问密钥，可读取笔记和已保存的草稿，请仅提供给可信客户端。">
      <div className="setting-row">
        <strong>开启 HTTP 服务</strong>
        <div className="mcp-command">
          <span className="setting-value" role="status">{busy ? "正在更新…" : url ? "运行中" : url === null ? "已关闭" : "状态未知"}</span>
          <Toggle label="开启 HTTP 服务" checked={!!url} onChange={configure} disabled={busy || url === undefined || (!url && !valid)} />
        </div>
      </div>
      <div className="setting-row">
        <strong><label htmlFor="mcp-port">监听端口</label></strong>
        <div className="mcp-command">
          {activePort && Number(activePort) !== Number(port) && <Action size="sm" disabled={busy || !valid} onClick={() => configure(true)}>应用端口</Action>}
          <Input id="mcp-port" className="field-input mcp-port" inputMode="numeric" value={port} disabled={busy}
            aria-invalid={!valid} onChange={e => { setPort(e.target.value); setError("") }} />
        </div>
      </div>
      {(!valid || error) && <p className="inline-error" role="alert">{!valid ? "请输入 1–65535 之间的整数端口" : error}</p>}
      <Action className="setting-row" disabled={!url || busy} onClick={() => copyUrl(url)} aria-label="复制 MCP 接口地址" title={url ? "复制完整 MCP 接口地址" : "请先开启 HTTP 服务"}>
        <strong>只读接口地址</strong>
        {url ? <span className="mcp-command"><code>http://127.0.0.1:{activePort}/mcp/••••</code><Icon name="copy" size={15} /></span> : <span>开启后可复制</span>}
      </Action>
      {url && <>
        <div className="setting-row">
          <strong>开启临时读写地址</strong>
          <Toggle label="开启临时读写地址" checked={!!writeUrl} disabled={busy} onChange={toggleWrite} />
        </div>
        <p className="setting-footnote">持有读写地址的客户端可在所有可见知识库创建和修改笔记草稿、新建知识库，并直接创建或修改小记。关闭、换端口或退出后地址失效。</p>
        {writeUrl && <Action className="setting-row" disabled={busy} onClick={() => copyUrl(writeUrl)} aria-label="复制临时读写地址">
          <strong>临时读写地址</strong>
          <span className="mcp-command"><code>http://127.0.0.1:{activePort}/mcp/••••</code><Icon name="copy" size={15} /></span>
        </Action>}
      </>}
    </SettingSection>
  )
}
