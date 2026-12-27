import { useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { open } from "@tauri-apps/plugin-dialog"
import { changed, flushAll, isEditing } from "../services/data"
import { backupInProgress } from "../services/backup"
import { syncInProgress } from "../services/sync"
import { withStorageMigration } from "../services/storageMigration"
import { useQuery } from "../services/hooks"
import { Action, Icon, SettingSection, Sheet } from "./Design"
import { ModalPresence } from "./ModalPresence"

export function StorageSettings({ notify }: { notify(message: string): void }) {
  const location = useQuery(() => invoke<string>("storage_location"))
  const [choice, setChoice] = useState<{ parent: string; path: string } | null>(null)
  const [progress, setProgress] = useState("")
  const [error, setError] = useState("")

  async function choose() {
    setError("")
    try {
      const parent = await open({ directory: true, multiple: false, title: "选择存放「浮光笔记数据」的文件夹" })
      if (!parent) return
      const path = await invoke<string>("storage_location", { parent })
      setChoice({ parent, path })
    } catch (e) {
      setError(`无法使用此位置：${e}`)
    }
  }

  async function migrate() {
    if (!choice || progress) return
    setError("")
    setProgress("正在保存本地修改…")
    try {
      await withStorageMigration(async () => {
        if (syncInProgress()) throw new Error("请等待当前同步结束后重试")
        if (backupInProgress()) throw new Error("请等待备份或恢复结束后重试")
        await flushAll()
        if (isEditing()) throw new Error("请结束编辑或等待导入完成后重试")
        const off = await listen<string>("storage-progress", event => setProgress(event.payload))
        try {
          await invoke("migrate_storage", { parent: choice.parent })
        } finally {
          off()
        }
      })
      setChoice(null)
      changed()
      notify("迁移完成，已使用新的存储位置")
    } catch (e) {
      setError(`迁移未完成：${e}`)
    } finally {
      setProgress("")
    }
  }

  return <>
    <SettingSection title="本地数据" footnote="包含笔记、已保存的草稿、附件和本地备份。更改位置时，会在所选文件夹中新建「浮光笔记数据」文件夹。">
      <div className="storage-location">
        <strong>当前存储位置</strong>
        <div className="storage-path">{location.data ?? location.error ?? "正在读取…"}</div>
      </div>
      <Action className="setting-row" disabled={!location.data || !!progress} onClick={() => void choose()}>
        <strong>更改存储位置</strong><Icon name="chevron" size={15}/>
      </Action>
    </SettingSection>
    {error && !choice && <p role="alert" className="inline-error">{error}</p>}
    <SettingSection title="同步与迁移">
      <p className="inline-status">迁移期间暂停同步。WebDAV 和 S3 的远端路径、登录凭据和同步记录保持不变。</p>
      <p className="inline-status">建议选择本机磁盘，避免将数据库放在网盘同步文件夹或网络挂载目录中。使用外接磁盘时，请在打开浮光笔记前连接磁盘。</p>
    </SettingSection>
    <ModalPresence>{choice && <Sheet title="迁移本地数据" kind="confirm" closing={false} busy={!!progress}
      onClose={() => { if (!progress) { setChoice(null); setError("") } }}
      submit={<Action className="primary-wide" disabled={!!progress} onClick={() => void migrate()}>{progress ? "迁移中…" : "确认迁移"}</Action>}>
      <div className="storage-confirm">
        <div>当前位置<div className="storage-path">{location.data}</div></div>
        <div>新位置<div className="storage-path">{choice.path}</div></div>
        <div>复制并校验通过后立即切换。原位置保留副本，后续修改只写入新位置。</div>
        {progress && <div role="status">{progress}</div>}
        {error && <div className="inline-error" role="alert">{error}</div>}
      </div>
    </Sheet>}</ModalPresence>
  </>
}
