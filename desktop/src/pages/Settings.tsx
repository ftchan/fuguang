import { FontSettings } from "../components/FontSettings"
import { AccessSettings } from "../components/AppAccess"
import { McpSettings } from "../components/McpSettings"
import { shortcuts, shortcutLabel } from "../services/shortcuts"
import {openInternal} from "../services/knowledge"
import {referencedParts,reclaimRemovedParts} from "../services/attachments"
import { StorageSettings } from "../components/StorageSettings"
import { tencentEndpoint, tencentRegion, tencentS3Config } from "@yumo/sync-core/tencentS3.ts"
import {ModalPresence} from '../components/ModalPresence'
import { Label } from "@/components/ui/label"
import { saveLibraries } from "../services/libraryExport"
import { Input } from "@/components/ui/input"
import { SyncDetails } from '../components/SyncDetails';
import { upgradeSync, applyPendingSync } from '../services/sync';
import { createUpgradeBackup } from '../services/backup';
import { SelectField } from "../components/SelectField"
import { useEditorPreferences, updateEditorPreferences } from "../services/preferences"
import { useEffect, useRef, useState } from "react"
import {
  Action,
  EmptyState,
  Icon,
  TopBar,
  SettingSection,
  Toggle,
  ChoiceGroup,
  Sheet,
  settingTitles,
  toolGroups,
  type SettingId,
  type ThemeMode,
} from "../components/Design"
import { repo, changed, flushAll } from "../services/data"
import { useQuery } from "../services/hooks"
import { exportBackup, restoreBackup, listLocalBackups, createLocalBackup, exportLocalBackup, dailyBackupIfEnabled } from "../services/backup"
import { exportDocument, importDocument, printNote } from "../services/transfer"
import {
  loadSync,
  saveSync,
  probeSync,
  synchronize,
  cancelSync,
  useSync,
  type Kind,
  type Config,
  type Credentials,
} from "../services/sync"
import type { Document } from "@yumo/core/domain/document.ts"
function DocumentExport({
  busy,
  run,
  notify,
}: {
  busy: boolean
  run(fn: () => Promise<unknown>): Promise<void>
  notify(message: string): void
}) {
  const [id, select] = useState("")
  const [format, setFormat] = useState<"md" | "html">("md")
  const [choosing, setChoosing] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const libraries = useQuery(() => repo.libraries())
  const [progress, setProgress] = useState("")
  const batch = (ids: string[] | null) => {
    setChoosing(false)
    void run(async () => {
      const result = await saveLibraries(ids, format, setProgress)
      if (result)
        notify(
          `已导出 ${result.libraries} 个知识库、${result.count} 篇笔记、${result.resources} 个资源${result.warnings.length ? "，详见包内转换报告" : ""}`,
        )
    })
  }
  const notes = useQuery(() => repo.summaries({ presentation: "note", order: "recent" }))
  const names = new Map(libraries.data?.map((l) => [l.id, l.name]))
  const options = notes.data
    ?.filter((note) => names.has(note.knowledgeBaseId ?? ""))
    .map((note) => ({
      value: note.id,
      label: [names.get(note.knowledgeBaseId ?? ""), note.title || "无标题笔记"]
        .filter(Boolean)
        .join(" / "),
    }))
  const selected = options?.some((note) => note.value === id) ? id : ""
  const formats = [
    ["md", "导出 Markdown"],
    ["html", "导出 HTML"],
    ["pdf", "打印 / 导出 PDF"],
  ] as const
  return (
    <>
      <SettingSection
        title="批量导出"
        footnote="ZIP 保留知识库目录、图片和附件，包含未发布的修改。全部知识库包括收件箱，不含小记和回收站。"
      >
        <div className="setting-field">
          <span>文档格式</span>
          <SelectField
            label="批量导出格式"
            value={format}
            disabled={busy}
            options={[
              { value: "md", label: "Markdown" },
              { value: "html", label: "HTML" },
            ]}
            onChange={(v) => setFormat(v === "html" ? "html" : "md")}
          />
        </div>
        <Action
          className="setting-row"
          disabled={busy || !libraries.data?.length}
          onClick={() => setChoosing(true)}
        >
          <strong>按知识库导出</strong>
          <Icon name="chevron" size={15} />
        </Action>
        <Action
          className="setting-row"
          disabled={busy || !libraries.data?.length}
          onClick={() => batch(null)}
        >
          <strong>一键导出全部知识库</strong>
          <Icon name="export" size={16} />
        </Action>
        {libraries.error && <p className="inline-error">{libraries.error}</p>}
        {libraries.data?.length === 0 && <p className="inline-status">暂无可导出的知识库</p>}
        {progress && (
          <p className="inline-status" role="status">
            {progress}
          </p>
        )}
      </SettingSection>
      <ModalPresence>
        {choosing && (
          <Sheet
            title="选择知识库"
            closing={false}
            onClose={() => setChoosing(false)}
            submit={
              <Action
                className="primary-wide"
                disabled={!selectedIds.length || busy}
                onClick={() => batch(selectedIds)}
              >
                导出所选（{selectedIds.length}）
              </Action>
            }
          >
            {libraries.data?.map((lib) => {
              const checked = selectedIds.includes(lib.id)
              return (
                <button type="button"
                  key={lib.id}
                  className="export-library-choice"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() =>
                    setSelectedIds((prev) =>
                      prev.includes(lib.id) ? prev.filter((id) => id !== lib.id) : [...prev, lib.id],
                    )
                  }
                >
                  <span className="export-check">{checked && <Icon name="check" size={14} />}</span>
                  <span>{lib.name}</span>
                  <small>{lib.count} 篇</small>
                </button>
              )
            })}
          </Sheet>
        )}
      </ModalPresence>
      <SettingSection title="单篇导出" footnote="导出所选笔记的当前内容，包含未发布的修改。">
        <div className="setting-field">
          <span>笔记</span>
          <SelectField
            label="选择笔记"
            value={selected}
            onChange={select}
            options={options ?? []}
            disabled={busy || !options?.length}
            placeholder={options?.length === 0 ? "暂无可导出的笔记" : "选择笔记"}
          />
        </div>
        {notes.error && <p className="inline-error">{notes.error}</p>}
        {formats.map(([format, title]) => (
          <Action
            key={format}
            className="setting-row"
            disabled={busy || !selected}
            onClick={() =>
              void run(async () => {
                const note = await repo.get(selected)
                if (!note || note.deletedAt) throw new Error("笔记不存在或已移入回收站")
                if (format === "pdf") return printNote(note)
                const warnings = await exportDocument(note, format)
                if (warnings.length) notify(warnings.join("；"))
              })
            }
          >
            <strong>{title}</strong>
            <Icon name="chevron" size={15} />
          </Action>
        ))}
      </SettingSection>
    </>
  )
}

export function Settings({
  id,
  onBack,
  theme,
  onTheme,
  notify,
}: {
  id: SettingId
  onBack(): void
  theme: ThemeMode
  onTheme(v: ThemeMode): void
  notify(s: string): void
}) {
  const [report,setReport]=useState<Awaited<ReturnType<typeof import("../services/importLakebook").chooseLakebook>>>()
  const [lakeProgress, setLakeProgress] = useState("")
  const [busy, setBusy] = useState(false),
    [confirm, setConfirm] = useState<null | (() => Promise<void>)>(null)
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
      changed()
    } catch (e) {
      notify(String(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="page inner-page setting-page">
      <TopBar title={settingTitles[id]} onBack={onBack} />
      {id === "access" && <AccessSettings notify={notify}/>}
      {(id === "s3" || id === "webdav") && (
        <SyncForm key={id} kind={id} notify={notify} />
      )}
      {id === "appearance" && (
        <>
          <SettingSection title="主题模式">
            <ChoiceGroup
              options={[
                { label: "跟随系统", preview: "system" },
                { label: "浅色", preview: "light" },
                { label: "深色", preview: "dark" },
              ]}
              initial="跟随系统"
              value={{ system: "跟随系统", light: "浅色", dark: "深色" }[theme]}
              onChange={(label) =>
                onTheme(
                  ({
                    跟随系统: "system",
                    浅色: "light",
                    深色: "dark",
                  } as const)[(label as "跟随系统")],
                )
              }
            />
          </SettingSection>
          <SettingSection title="字体"><FontSettings /></SettingSection>
        </>
      )}
      {id === "storage" && <StorageSettings notify={notify} />}
      {id === "backup" && (
        <>
          <LocalBackupSettings notify={notify}/>
          <SettingSection title="完整备份">
            <Action
              className="setting-row"
              disabled={busy}
              onClick={() => void run(exportBackup)}
            >
              <strong>导出完整备份</strong>
              <Icon name="chevron" size={15} />
            </Action>
            <Action
              className="setting-row"
              disabled={busy}
              onClick={() =>
                setConfirm(() => async () => {
                  if (await restoreBackup()) notify("已恢复备份，同步已暂停")
                })
              }
            >
              <strong>从完整备份恢复</strong>
              <Icon name="chevron" size={15} />
            </Action>
          </SettingSection>
        </>
      )}
      {id === "transfer" && (
        <>
          <SettingSection title="导入" footnote="每个 Lakebook 文件新建一个知识库。自动下载语雀图片和允许下载的附件，受限资源保留来源。">
            <Action
              className="setting-row"
              disabled={busy}
              onClick={() => void run(async () => {
                const { chooseLakebook } = await import("../services/importLakebook")
                const result = await chooseLakebook(setLakeProgress)
                if (result) setReport(result)
              })}
            >
              <strong>导入语雀知识库（.lakebook）</strong>
              {lakeProgress && <span className="setting-value" role="status">{lakeProgress}</span>}
              <Icon name="chevron" size={15} />
            </Action>
            <Action
              className="setting-row"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const result = await importDocument()
                  if (result)
                    notify(
                      result.warnings.length
                        ? `已导入：${result.warnings.join("；")}`
                        : "已导入到收件箱",
                    )
                })
              }
            >
              <strong>导入 Markdown / HTML</strong>
              <Icon name="chevron" size={15} />
            </Action>
          </SettingSection>
          <DocumentExport busy={busy} run={run} notify={notify} />
        </>
      )}
      {id === "trash" && <Trash notify={notify} />}
      {id === "preferences" && <><EditorPreferenceRows notify={notify}/><PreferenceRows notify={notify} /></>}
      {id === "mcp" && <McpSettings notify={notify} />}
      {id === "help" && (
        <><SettingSection title="使用帮助">
          <p className="inline-status">
            笔记自动保存草稿，发布后更新阅读版本。删除的内容可以在回收站恢复。通过相同的
            S3 或 WebDAV 目录与手机同步。
          </p>
        </SettingSection>
        <SettingSection title="快捷键">
          {shortcuts.map(item => <div className="setting-row" key={item.action}>
            <strong>{item.label}</strong><kbd>{shortcutLabel(item.keys)}</kbd>
          </div>)}
        </SettingSection>
        <SettingSection title="笔记正文">
          {toolGroups.flatMap(group => group.tools).map(tool => tool.keys && <div className="setting-row" key={tool.icon}>
            <strong>{tool.label}</strong><kbd>{shortcutLabel(tool.keys)}</kbd>
          </div>)}
          <div className="setting-row"><strong>撤销</strong><kbd>{shortcutLabel("⌘ Z")}</kbd></div>
        </SettingSection></>
      )}
      {id === "about" && (
        <SettingSection title="浮光笔记">
          <div className="setting-row">
            <strong>版本</strong>
            <span>1.0.0 · {navigator.platform.startsWith("Win") ? "Windows" : "macOS"}</span>
          </div>
          <p className="inline-status">
            本地优先的笔记与知识库。桌面与手机共享正文格式及同步协议。
          </p>
        </SettingSection>
      )}
      <ModalPresence>{report && <Sheet title="知识库导入结果" closing={false} onClose={()=>setReport(undefined)}>
        <p>{report.summary}</p>
        {report.failures.map(name=><p className="inline-error" key={name}>附件下载失败，已保留卡片 · {name}</p>)}
        {report.warnings.map(({title,message,id})=><Action className="lake-warning" key={id+message} onClick={()=>{setReport(undefined);openInternal({documentId:id})}}><strong>{title}</strong>{message}</Action>)}
      </Sheet>}</ModalPresence>
      {busy && !lakeProgress && <p className="inline-status">正在处理…</p>}
      <ModalPresence>{confirm && (
        <Sheet kind="confirm"
          submit={
            <Action
              className="primary-wide"
              disabled={busy}
              onClick={() => {
                const action = confirm
                setConfirm(null)
                void run(action)
              }}
            >
              选择备份并恢复
            </Action>
          }
          title="恢复将替换当前本地内容"
          closing={false}
          onClose={() => setConfirm(null)}
        >
          <p>恢复前会自动保留安全备份，恢复后暂停同步。</p>

        </Sheet>
      )}</ModalPresence>
    </main>
  )
}
function EditorPreferenceRows({notify}:{notify(s:string):void}) {
  const prefs=useEditorPreferences(state=>state.value)
  const libraries=useQuery(()=>repo.libraries())
  const update=(patch:Parameters<typeof updateEditorPreferences>[0])=>void updateEditorPreferences(patch).catch(e=>notify(String(e)))
  return <><SettingSection title="编辑器">
    <div className="setting-row"><strong>自动保存</strong><span className="setting-value">已开启</span></div>
    {([{key:"showWordCount",label:"显示字数"},{key:"spellcheck",label:"拼写检查"},{key:"markdownShortcuts",label:"Markdown 快捷输入"}] as const).map(item=><div className="setting-row" key={item.key}><strong>{item.label}</strong><Toggle label={item.label} checked={prefs[item.key]} onChange={value=>update({[item.key]:value})}/></div>)}
  </SettingSection>
  <SettingSection title="标签页">
    <div className="setting-row"><strong>双击关闭标签页</strong>
      <Toggle label="双击关闭标签页" checked={prefs.doubleClickCloseTab} onChange={doubleClickCloseTab=>update({doubleClickCloseTab})}/>
    </div>
  </SettingSection>
  <SettingSection title="启动设置"><div className="setting-field"><span>启动页面</span><SelectField label="启动页面" value={prefs.startPage} options={[{value:"index",label:"首页"},{value:"memos",label:"小记"},{value:"last",label:"上次打开的页面"}]} onChange={value=>update({startPage:value as typeof prefs.startPage})}/></div><div className="setting-field"><span>默认知识库</span><SelectField label="默认知识库" disabled={!libraries.data} value={libraries.data?.some(lib=>lib.id===prefs.defaultLibrary)||prefs.defaultLibrary==="ask"?prefs.defaultLibrary:"inbox"} options={[...(libraries.data??[]).map(lib=>({value:lib.id,label:lib.name})),{value:"ask",label:"每次询问"}]} onChange={defaultLibrary=>update({defaultLibrary})}/></div></SettingSection></>
}
function PreferenceRows({ notify }: { notify(s: string): void }) {
  const query = useQuery(() =>
    repo.preference("appearance", {
      readerFont: "standard",
      readerLine: "comfortable",
    }),
  )
  const updates=useRef(Promise.resolve())
  const update = (key: string, value: string) => {
    updates.current=updates.current.catch(()=>{}).then(async()=>{
      const current=await repo.preference("appearance",{readerFont:"standard",readerLine:"comfortable"})
      await repo.setPreference("appearance",{...current,[key]:value})
      changed()
    }).catch(error=>notify(String(error)))
  }

  return (
    <SettingSection title="阅读设置">
      <Label className="setting-field">
        <span>字号</span>
        <SelectField label="字号" value={query.data?.readerFont ?? "standard"} disabled={!query.data}
          options={[{value:"small",label:"小"},{value:"standard",label:"标准"},{value:"large",label:"大"}]} onChange={value=>update("readerFont",value)}/>

      </Label>
      <Label className="setting-field">
        <span>行距</span>
        <SelectField label="行距" value={query.data?.readerLine ?? "comfortable"} disabled={!query.data}
          options={[{value:"compact",label:"紧凑"},{value:"comfortable",label:"舒适"},{value:"loose",label:"宽松"}]} onChange={value=>update("readerLine",value)}/>

      </Label>
    </SettingSection>
  )
}
type S3Mode = "generic" | "tencent-s3" | "tencent"
const s3Options: { value: S3Mode; label: string }[] = [
  { value: "generic", label: "兼容 S3" },
  { value: "tencent-s3", label: "腾讯云 COS（S3 兼容）" },
  { value: "tencent", label: "腾讯云 COS（手动配置）" },
]
const emptyForm: Record<string, string> = {
  addressType: "service", endpoint: "", region: "", bucket: "", prefix: "", accessKey: "", secretKey: "",
  sessionToken: "", url: "", username: "", password: "",
}

function SyncForm({ kind, notify }: { kind: Kind ; notify(s: string): void }) {
  const runtime = useSync()
  const [busy, setBusy] = useState(false),
    [form, setForm] = useState(emptyForm),
    [auto, setAuto] = useState(false),
    [http, setHttp] = useState(false),
    [pathStyle, setPathStyle] = useState(true),
    [mode, setMode] = useState<S3Mode>("generic"),
    [showSecrets,setShowSecrets]=useState(false),
    [loaded, setLoaded] = useState(false)
  const preset = mode === "tencent-s3"
  const tencent = mode !== "generic"
  const region = preset ? tencentRegion(form.region) : undefined
  // Keep unsaved values in this form only. Never carry credentials, cleartext
  // transport or automatic sync consent across different service selections.
  const drafts = useRef(new Map<S3Mode, { form: typeof form; http: boolean; auto: boolean; pathStyle: boolean }>())
  const switchMode = (value: string) => {
    const next = s3Options.find(option => option.value === value)?.value
    if (!next || next === mode) return
    drafts.current.set(mode, { form, http, auto, pathStyle })
    const draft = drafts.current.get(next)
    setMode(next)
    setForm(draft?.form ?? emptyForm)
    setHttp(draft?.http ?? false)
    setAuto(draft?.auto ?? false)
    setPathStyle(draft?.pathStyle ?? next === "generic")
    setShowSecrets(false)
  }
  useEffect(() => {
    let active = true
    loadSync(kind)
      .then(({ configuration, credentials }) => {
        if (!active) return
        if (configuration) {
          const values = { ...emptyForm }
          for (const [key, value] of Object.entries({ ...configuration.config, ...credentials })) {
            if (key in emptyForm && typeof value === "string") values[key] = value
          }
          setAuto(configuration.autoSync)
          setHttp(configuration.config.allowHttp)
          if (configuration.kind === "s3") {
            setPathStyle(configuration.config.pathStyle)
            const saved = configuration.config
            if (saved.vendor === "tencent") {
              const standard = !saved.allowHttp && !saved.pathStyle &&
                tencentRegion(saved.region) === saved.region && saved.endpoint === tencentEndpoint(saved.region)
              const usePreset = standard || configuration.tencentPreset || saved.bucketDomain
              if (standard && !saved.bucketDomain) values.endpoint = ""
              values.addressType = saved.bucketDomain ? "bucket" : "service"
              setMode(usePreset ? "tencent-s3" : "tencent")
            }
          }
          setForm(values)
        }
        setLoaded(true)
      })
      .catch((e) => notify(String(e)))
    return () => {
      active = false
    }
  }, [kind])
  const config = (): Config =>
    kind === "s3"
      ? {
          kind,
          target: "",
          autoSync: auto,
          ...(preset && form.endpoint.trim() ? { tencentPreset: true } : {}),
          config: preset ? tencentS3Config(form.region, form.bucket, form.prefix, form.endpoint, form.addressType === "bucket") : {
            vendor: mode,
            endpoint: form.endpoint,
            region: form.region,
            bucket: form.bucket,
            prefix: form.prefix,
            pathStyle: tencent ? false : pathStyle,
            allowHttp: http,
          },
        }
      : {
          kind,
          target: "",
          autoSync: auto,
          config: { url: form.url, prefix: form.prefix, allowHttp: http },
        }
  const credentials = (): Credentials =>
    kind === "s3"
      ? {
          accessKey: form.accessKey,
          secretKey: form.secretKey,
          sessionToken: form.sessionToken || undefined,
        }
      : { username: form.username, password: form.password }
  const run = async (task: () => Promise<unknown>) => {
    if (busy || runtime.running) return
    setBusy(true)
    try {
      await task()
    } catch (e) {
      notify(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const fields =
    kind === "s3"
      ? [
          ...(preset ? [["region", "存储桶地域"], ["endpoint", "自定义地址（选填）"], ...(form.endpoint.trim() ? [["addressType", "地址类型"]] : [])] : [["endpoint", "Endpoint"], ["region", "Region"]]),
          ["bucket", tencent ? "存储桶（含 APPID）" : "Bucket"],
          ["prefix", "路径前缀"],
          ["accessKey", tencent ? "SecretId" : "Access Key"],
          ["secretKey", tencent ? "SecretKey" : "Secret Key"],
          ["sessionToken", "Session Token（选填）"],
        ]
      : [
          ["url", "服务器地址"],
          ["prefix", "远程目录"],
          ["username", "用户名"],
          ["password", "密码"],
        ]
  return (
    <>
      <div className="sync-status">
        <span className={`sync-badge ${runtime.running ? "ok" : ""}`}>
          <Icon name={kind === "s3" ? "cloud" : "server"} size={22} />
        </span>
        <span className="sync-status-copy">
          <strong>{runtime.running ? "正在同步" : "本机同步配置"}</strong>
          <small role="status">{runtime.message || "凭据仅保存在系统钥匙串"}</small>
        </span>
      </div>
      <SettingSection title={kind === "s3" ? "S3 存储" : "WebDAV 服务器"}
        footnote={preset ? (form.endpoint.trim()
          ? (form.addressType === "bucket" ? "直接使用自定义地址，不再添加桶名。" : "自动在服务域名前添加桶名。已绑定存储桶的域名请选择对应的地址类型。")
          : region
          ? `服务地址 ${tencentEndpoint(region)} · HTTPS · 虚拟主机式寻址 · 签名 V4`
          : "填写地域（如 ap-guangzhou）或粘贴 COS 服务地址，无需在地址中添加桶名。") : undefined}>
        {kind === "s3" && <div className="setting-field">
          <span>服务商</span>
          <SelectField label="S3 服务商" value={mode} disabled={!loaded || busy || runtime.running}
            options={s3Options} onChange={switchMode}/>
        </div>}
        {fields.map(([key, label]) => key === "addressType" ? (
          <div key={key} className="setting-field">
            <span>地址类型</span>
            <SelectField label="地址类型" value={form.addressType} disabled={!loaded || busy || runtime.running}
              options={[{ value: "service", label: "服务地址（自动添加桶名）" }, { value: "bucket", label: "已绑定存储桶的地址" }]}
              onChange={addressType => setForm({ ...form, addressType })}/>
          </div>
        ) : (
          <Label className="setting-field" key={key}>
            <span>{label}</span>
            <Input
              className="field-input"
              disabled={!loaded || busy || runtime.running}
              type={
                !showSecrets && ["accessKey", "secretKey", "password", "sessionToken"].includes(key)
                  ? "password"
                  : "text"
              }
              placeholder={({
                endpoint: preset ? (region ? tencentEndpoint(region) : "留空按地域生成，或输入 HTTPS 地址") : tencent ? "https://cos.ap-guangzhou.myqcloud.com" : "https://s3.example.com",
                region: tencent ? "例如 ap-guangzhou" : "例如 ap-southeast-1",
                bucket: tencent ? "例如 notes-1250000000" : "存储桶名称", prefix: "例如 notes/",
                accessKey: tencent ? "输入腾讯云 SecretId" : "输入 Access Key",
                secretKey: tencent ? "输入腾讯云 SecretKey" : "输入 Secret Key", sessionToken: "选填", url: "https://example.com/dav/",
                username: "输入用户名", password: "输入密码",
              } as Record<string, string>)[key]}
              autoCapitalize="none"
              spellCheck={false}
              value={form[key]}
              onChange={(e) => setForm({ ...form, [key]: e.target.value })}
            />
          </Label>
        ))}
      </SettingSection>
      <SettingSection title="同步选项">
        <div className="setting-row"><strong>显示凭据</strong><Toggle label="显示凭据" checked={showSecrets} onChange={setShowSecrets}/></div>
        <div className="setting-row">
          <strong>前台自动同步</strong>
          <Toggle checked={auto} onChange={setAuto} label="前台自动同步" />
        </div>
        {!preset && <div className="setting-row">
          <strong>允许 HTTP</strong>
          <Toggle checked={http} onChange={setHttp} label="允许 HTTP" />
        </div>}
        {kind === "s3" && !tencent && (
          <div className="setting-row">
            <strong>Path Style</strong>
            <Toggle
              checked={pathStyle}
              onChange={setPathStyle}
              label="Path Style"
            />
          </div>
        )}
      </SettingSection>
      <div className="form-actions">
        <Action
          className="primary-wide"
          disabled={!loaded || busy || runtime.running}
          onClick={() =>
            void run(async () => {
              await probeSync(config(), credentials())
              notify("连接测试成功")
            })
          }
        >
          测试连接
        </Action>
        <Action
          className="primary-wide"
          disabled={!loaded || busy || runtime.running}
          onClick={() =>
            void run(async () => {
              await saveSync(config(), credentials())
              notify("配置已保存")
            })
          }
        >
          保存配置
        </Action>
        <Action
          className="primary-wide"
          disabled={!loaded || busy || runtime.running}
          onClick={() =>
            void run(async () => {
              await saveSync(config(), credentials())
              await synchronize(kind)
              notify(useSync.getState().message)
            })
          }
        >
          立即同步
        </Action>
      </div>
      <SyncDetails notify={notify} disabled={busy || runtime.running} onApply={()=>void run(async()=>{await applyPendingSync();notify('待处理内容已检查');})} />
      <section className="setting-section sync-history"><h3>历史增量同步格式</h3><p>先升级所有设备并停止其他设备同步。升级前自动生成长期保留的完整备份，复制并验证新空间后切换；旧内容保留，旧客户端会停止写入。升级中断可重试。需要回退时，恢复升级备份并配置新的同步目录。</p><Action className="setting-row" disabled={busy || runtime.running} onClick={()=>void run(async()=>{await saveSync(config(),credentials());await upgradeSync(kind,createUpgradeBackup);notify('增量格式升级完成');})}>其他设备已停止同步，备份并升级</Action></section>
      {runtime.running && (
        <Action className="setting-row" onClick={cancelSync}>
          取消同步
        </Action>
      )}
    </>
  )
}
function Trash({ notify }: { notify(s: string): void }) {
  const query = useQuery(async () => ({
    docs: await repo.list({ trash: true }),
    libraries: await repo.libraries(true),
  }))
  const [deleting, setDeleting] = useState<{
    all: boolean
    docs: string[]
    libraries: string[]
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const { docs = [], libraries = [] } = query.data ?? {}
  const run = async (fn: () => Promise<unknown>, successMessage?: string) => {
    if (busy) return
    setBusy(true)
    try {
      await flushAll()
      await fn()
      changed()
      if (successMessage) notify(successMessage)
    } catch (e) {
      notify(String(e))
    } finally {
      setBusy(false)
    }
  }
  if (query.data && !query.loading && !query.error && !docs.length && !libraries.length) {
    return <EmptyState icon="trash" title="回收站为空" />
  }
  return (
    <>
      <SettingSection title={
        <span className="trash-heading">
          已删除内容
          {(docs.length > 0 || libraries.length > 0) && (
            <Action
              className="danger"
              disabled={busy || query.loading || !!query.error}
              onClick={() => setDeleting({
                all: true,
                docs: docs.map(doc => doc.id),
                libraries: libraries.map(lib => lib.id),
              })}
            >
              清空回收站
            </Action>
          )}
        </span>
      }>
        {libraries.map((lib) => (
          <div className="setting-row" key={lib.id}>
            <strong>{lib.name}</strong>
            <Action disabled={busy} onClick={() => void run(() => repo.restoreLibrary(lib.id), "知识库已恢复")}>
              恢复
            </Action>
            <Action disabled={busy} className="danger" onClick={() => setDeleting({ all: false, docs: [], libraries: [lib.id] })}>
              永久删除
            </Action>
          </div>
        ))}
        {docs.map((doc) => (
          <div className="setting-row" key={doc.id}>
            <strong>{doc.title || (doc.presentation === "memo" ? "无标题小记" : "无标题笔记")}</strong>
            <Action
              disabled={busy}
              onClick={() => void run(
                () => repo.restoreDocument(doc.id),
                doc.presentation === "memo" ? "小记已恢复" : "笔记已恢复",
              )}
            >
              恢复
            </Action>
            <Action disabled={busy} className="danger" onClick={() => setDeleting({ all: false, docs: [doc.id], libraries: [] })}>
              永久删除
            </Action>
          </div>
        ))}
        {query.error && <p className="inline-error">{query.error}</p>}
      </SettingSection>
      <ModalPresence>{deleting && (
        <Sheet
          kind="danger"
          busy={busy}
          title={deleting.all ? "清空回收站？" : "永久删除？"}
          closing={false}
          onClose={() => { if (!busy) setDeleting(null) }}
          submit={
            <Action
              className="primary-wide"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const before = await referencedParts(repo.db)
                  await repo.emptyTrash(deleting.docs, deleting.libraries)
                  setDeleting(null)
                  await reclaimRemovedParts(before).catch(() => notify("内容已删除，部分附件缓存暂未清理"))
                })
              }
            >
              {deleting.all ? "确认清空" : "永久删除"}
            </Action>
          }
        >
          <p>{deleting.all
            ? `将永久删除回收站中的全部 ${deleting.docs.length + deleting.libraries.length} 项内容，删除后无法恢复。`
            : "永久删除后无法恢复。"}</p>
        </Sheet>
      )}</ModalPresence>
    </>
  )
}

function LocalBackupSettings({notify}:{notify(s:string):void}){
  const [busy,setBusy]=useState(false)
  const query=useQuery(async()=>({enabled:await repo.preference('autoBackup',false),error:await repo.preference('backupError',''),entries:await listLocalBackups()}))
  const run=async(task:()=>Promise<unknown>)=>{if(busy)return;setBusy(true);try{await task();changed()}catch(error){notify(String(error))}finally{setBusy(false)}}
  return <><SettingSection title="本地备份" footnote="使用应用时每日备份，保留最近 7 份。可将备份导出到其他位置保存。"><div className="setting-row"><strong>使用应用时每日备份</strong><Toggle label="使用应用时每日备份" checked={query.data?.enabled??false} disabled={!query.data || busy} onChange={enabled=>{if(!query.data||busy)return;void run(async()=>{await repo.setPreference('autoBackup',enabled);if(enabled){changed();await dailyBackupIfEnabled()}})}}/></div><Action className="setting-row" disabled={busy} onClick={()=>void run(async()=>{await createLocalBackup();notify('本地备份已完成')})}>立即备份</Action>{query.data?.error&&<p className="inline-error">{query.data.error}</p>}{query.error&&<p className="inline-error">{String(query.error)}</p>}</SettingSection><SettingSection title="已保存的备份">{query.data?.entries.map(entry=><Action key={entry.path} className="setting-row" disabled={busy} onClick={()=>void run(()=>exportLocalBackup(entry))}><strong>{new Date(entry.createdAt).toLocaleString()}</strong><span>{(entry.size/1024/1024).toFixed(1)} MB · 导出</span></Action>)}{query.data&&!query.data.entries.length&&<p className="inline-status">还没有本地备份</p>}</SettingSection></>
}
