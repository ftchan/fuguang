import type { DatabasePort } from "@yumo/core/ports.ts"

export interface Grant {
  name: string
  mode: "read" | "create" | "write"
  libraries: string[] | null // null explicitly includes future libraries
  memos: boolean
}
export interface McpClient extends Grant { id: string }
export interface AuditRow {
  id: number
  time: number
  client: string
  label: string
  transport: "HTTP" | "stdio"
  tool: string
  status: "pending" | "success" | "failed" | "denied"
  target: string | null
  revision: number | null
}
type LocalDb = Pick<DatabasePort, "execAsync" | "runAsync" | "getFirstAsync" | "getAllAsync">
const schema = `
CREATE TABLE IF NOT EXISTS clients (
 id TEXT PRIMARY KEY, digest TEXT UNIQUE NOT NULL, grant_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS audit (
 id INTEGER PRIMARY KEY AUTOINCREMENT, time INTEGER NOT NULL, client TEXT NOT NULL, label TEXT NOT NULL,
 transport TEXT NOT NULL, tool TEXT NOT NULL, status TEXT NOT NULL, target TEXT, revision INTEGER
);
CREATE TRIGGER IF NOT EXISTS trim_audit AFTER INSERT ON audit BEGIN
 DELETE FROM audit WHERE id <= NEW.id - 1000;
END;`

export async function keyDigest(key: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key))
  return Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, "0")).join("")
}

function validate(grant: Grant): Grant {
  const { name, libraries, mode, memos } = grant
  if (!name.trim() || name.trim().length > 64) throw Error("请输入 1–64 字的客户端名称")
  if (!["read", "create", "write"].includes(mode) || typeof memos !== "boolean" ||
      !(libraries === null || (Array.isArray(libraries) && libraries.every(id => typeof id === "string" && id.length))))
    throw Error("授权配置无效")
  if (!memos && libraries?.length === 0) throw Error("请至少选择一个知识库或开启小记")
  return { name: name.trim(), libraries, mode, memos }
}

// Explicit allowlist: a future MCP tool must declare its permission before external use.
export function allows(grant: Grant, name: string) {
  const notes = grant.libraries === null || grant.libraries.length > 0
  switch (name) {
    case "search_libraries": case "read_library": case "search_notes": case "read_note":
      return notes
    case "search_memos": case "read_memo": case "list_memo_tags":
      return grant.memos
    case "create_library": return grant.libraries === null && grant.mode !== "read"
    case "create_note": return notes && grant.mode !== "read"
    case "create_memo": return grant.memos && grant.mode !== "read"
    case "update_memo": return grant.memos && grant.mode === "write"
    case "update_note": case "append_note": return notes && grant.mode === "write"
    default: return false
  }
}

export function accessStore(db: LocalDb) {
  let ready: Promise<void> | undefined
  const init = () => ready ??= db.execAsync(schema).catch(error => { ready = undefined; throw error })
  const decode = (row: { id: string; grant_json: string }): McpClient =>
    ({ ...validate(JSON.parse(row.grant_json)), id: row.id })
  return {
    async clients() {
      await init()
      return (await db.getAllAsync<{ id: string; grant_json: string }>("SELECT id,grant_json FROM clients ORDER BY rowid DESC")).map(decode)
    },
    async resolve(digest: string) {
      await init()
      const row = await db.getFirstAsync<{ id: string; grant_json: string }>("SELECT id,grant_json FROM clients WHERE digest=?", digest)
      return row ? decode(row) : null
    },
    async issue(grant: Grant) {
      await init()
      const key = crypto.randomUUID()
      const id = crypto.randomUUID()
      await db.runAsync("INSERT INTO clients VALUES(?,?,?)", id, await keyDigest(key), JSON.stringify(validate(grant)))
      return { id, key }
    },
    async edit(id: string, grant: Grant) {
      await init()
      if (!(await db.runAsync("UPDATE clients SET grant_json=? WHERE id=?", JSON.stringify(validate(grant)), id)).changes)
        throw Error("客户端已撤销")
    },
    async rotate(id: string) {
      await init()
      const key = crypto.randomUUID()
      if (!(await db.runAsync("UPDATE clients SET digest=? WHERE id=?", await keyDigest(key), id)).changes)
        throw Error("客户端已撤销")
      return { id, key }
    },
    async revoke(id: string) {
      await init()
      await db.runAsync("DELETE FROM clients WHERE id=?", id)
    },
    async recent(before = Number.MAX_SAFE_INTEGER) {
      await init()
      return db.getAllAsync<AuditRow>("SELECT * FROM audit WHERE id < ? ORDER BY id DESC LIMIT 20", before)
    },
    async begin(client: McpClient, transport: AuditRow["transport"], tool: string) {
      await init()
      const { lastInsertRowId } = await db.runAsync(
        "INSERT INTO audit(time,client,label,transport,tool,status) VALUES(?,?,?,?,?,'pending')",
        Date.now(), client.id, client.name, transport, tool)
      return async (status: AuditRow["status"], data?: object) => {
        const item = data && "library" in data ? data.library : data
        const target = item && typeof item === "object" && "id" in item && typeof item.id === "string" ? item.id : null
        const revision = data && "revision" in data && typeof data.revision === "number" ? data.revision : null
        await db.runAsync("UPDATE audit SET status=?,target=?,revision=? WHERE id=?", status, target, revision, lastInsertRowId)
      }
    },
  }
}

export type AccessStore = ReturnType<typeof accessStore>
