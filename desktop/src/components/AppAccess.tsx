import { useEffect, useState, type FormEvent, type ReactNode } from "react"
import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { accessStatus, changeAccess, unlock, type AccessStatus } from "../services/access"
import { Icon } from "./Icon"

function PasswordField({ label, value, set, focus = false, fresh = false }: {
  label: string
  value: string
  set: (value: string) => void
  focus?: boolean
  fresh?: boolean
}) {
  return <label className="access-field">
    {label}
    <input type="password" required autoFocus={focus} value={value}
      placeholder={fresh ? "至少 8 位" : "请输入访问密码"}
      autoComplete={fresh ? "new-password" : "current-password"} spellCheck={false}
      onChange={event => set(event.target.value)}/>
  </label>
}

export function AccessGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AccessStatus>()
  const [password, setPassword] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const ready = status === "enabled" || status === "disabled"
  useEffect(() => {
    const theme = localStorage.getItem("shiye-theme")
    document.documentElement.dataset.theme = theme === "dark" ||
      (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light"
    void accessStatus().then(setStatus, () => setError("无法读取访问密码设置，请重新打开浮光笔记。"))
  }, [])
  useEffect(() => {
    if (ready) return
    // The normal close handler belongs to Workspace, which is not mounted yet.
    const quit = () => void invoke("finish_exit")
    const handlers = [
      listen("yumo-exit-requested", quit),
      getCurrentWindow().onCloseRequested(event => { event.preventDefault(); quit() }),
    ]
    return () => handlers.forEach(pending => void pending.then(off => off()))
  }, [ready])

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError("")
    try {
      await unlock(password)
      setPassword("")
      setStatus("enabled")
    } catch {
      setError("无法解锁，请检查访问密码后重试。")
      setPassword("")
    } finally { setBusy(false) }
  }

  if (ready) return children
  return <main className="access-screen">
    <div className="access-drag" data-tauri-drag-region/>
    <form className="access-form" onSubmit={submit}>
      <img src="/app-icon.png" alt="" width="46" height="46"/>
      <h1>{status === "locked" ? "解锁浮光笔记" : "浮光笔记"}</h1>
      {status === "locked" && <PasswordField label="访问密码" value={password} set={setPassword} focus/>}
      {error && <p role="alert">{error}</p>}
      {status === "locked" && <button className="access-submit" disabled={busy || !password}>
        {busy ? "正在验证…" : "解锁"}
      </button>}
    </form>
  </main>
}

export function AccessSettings({ notify }: { notify(message: string): void }) {
  const [enabled, setEnabled] = useState<boolean>()
  const [current, setCurrent] = useState("")
  const [next, setNext] = useState("")
  const [confirm, setConfirm] = useState("")
  const [remove, setRemove] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  useEffect(() => {
    void accessStatus().then(state => setEnabled(state === "enabled"),
      () => setError("无法读取访问密码设置"))
  }, [])
  function reset() {
    setCurrent("")
    setNext("")
    setConfirm("")
    setError("")
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || enabled === undefined) return
    if (!remove && next.trim().length < 8) return setError("请设置至少 8 位访问密码")
    if (!remove && next !== confirm) return setError("两次输入的密码不一致")
    setBusy(true)
    try {
      await changeAccess(current, remove ? null : next)
      notify(remove ? "访问密码已关闭" : enabled ? "访问密码已修改" : "访问密码已开启")
      setEnabled(!remove)
      setRemove(false)
      reset()
    } catch (e) { setError(String(e)) }
    finally { setBusy(false) }
  }
  if (enabled === undefined) return <p role="status">{error || "正在读取设置…"}</p>
  return <form className="access-form" onSubmit={submit}>
    <div className="access-summary"><Icon name="shield" size={20}/>
      <strong>启动时验证</strong><span>{enabled ? "已开启" : "未开启"}</span>
    </div>
    <p>{remove
      ? "关闭后，启动浮光笔记将不再验证密码。已保存的 AI 密钥会从本机凭据文件移除，仅在本次运行中可用。"
      : "每次启动本机浮光笔记时验证密码，解锁后才能进入工作区。此密码也用于加密保存 AI 密钥，不加密笔记文件和备份。"}</p>
    {enabled && <PasswordField label="当前密码" value={current} set={setCurrent}/>}
    {!remove && <>
      <PasswordField label={enabled ? "新密码" : "设置密码"} value={next} set={setNext} fresh/>
      <PasswordField label="确认密码" value={confirm} set={setConfirm} fresh/>
      <p>请妥善保管密码，浮光笔记无法找回密码。</p>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="access-actions">
      <button className="access-submit" disabled={busy}>
        {busy ? "正在保存…" : remove ? "确认关闭" : enabled ? "修改密码" : "开启访问密码"}
      </button>
      {enabled && <button type="button" disabled={busy} onClick={() => { reset(); setRemove(!remove) }}>
        {remove ? "取消" : "关闭访问密码"}
      </button>}
    </div>
  </form>
}
