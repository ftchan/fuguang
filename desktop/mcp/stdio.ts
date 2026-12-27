import { closeSync, openSync, readFileSync, statSync } from "node:fs"
import { homedir } from "node:os"
import { isAbsolute, join } from "node:path"
import { DatabaseSync, type SQLInputValue } from "node:sqlite"
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js"
import { createKnowledgeApi } from "@yumo/core/api/knowledgeApi.ts"
import { DocumentRepository } from "@yumo/core/storage/DocumentRepository.ts"
import type { DatabasePort } from "@yumo/core/ports.ts"
import { accessStore, keyDigest } from "../src/services/mcpAccess.ts"
import { createNoteServer, legacyClient } from "../src/services/noteMcp.ts"
import { NoteWriteError, noteWriter } from "../src/services/noteMcpWrite.ts"

const home = homedir()
const base = process.platform === "darwin" ? join(home, "Library", "Application Support")
  : process.platform === "win32" ? process.env.APPDATA || join(home, "AppData", "Roaming")
  : process.env.XDG_DATA_HOME || join(home, ".local", "share")
const dir = process.env.YUMO_DATA_DIR || join(base, "com.yumo.notes.desktop")
function location() {
  let raw: string
  try {
    raw = readFileSync(join(dir, "storage-location.json"), "utf8")
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return dir
    throw e
  }
  const { path, id } = JSON.parse(raw)
  if (!isAbsolute(path) || readFileSync(join(path, ".yumo-storage-id"), "utf8") !== id)
    throw new Error("无法访问浮光笔记存储位置")
  return path
}
let current: string | undefined
let db: DatabaseSync | undefined
function database() {
  const path = location()
  if (!db || current !== path) {
    const next = new DatabaseSync(join(path, "shiye.db"), { readOnly: true })
    next.exec("PRAGMA query_only=ON; PRAGMA busy_timeout=3000")
    db?.close()
    db = next
    current = path
  }
  return db
}
const deny = async (): Promise<never> => { throw new Error("笔记 MCP 仅支持查询") }
const port: DatabasePort = {
  async getAllAsync<T>(sql: string, ...args: SQLInputValue[]) {
    return database().prepare(sql).all(...args) as T[]
  },
  async getFirstAsync<T>(sql: string, ...args: SQLInputValue[]) {
    return (database().prepare(sql).get(...args) as T | undefined) ?? null
  },
  runAsync: deny, execAsync: deny, withExclusiveTransactionAsync: deny, serializeAsync: deny,
}
// Pin the database for one write. Reads remain on their own query-only connection.
const writable: DatabasePort = {
  ...port,
  async withExclusiveTransactionAsync(task) {
    const path = join(location(), "shiye.db")
    if (!statSync(path).isFile()) throw new NoteWriteError("请先在浮光笔记中初始化数据库")
    const conn = new DatabaseSync(path)
    const tx = connectionPort(conn)
    try {
      conn.exec("PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; BEGIN IMMEDIATE")
      await task(tx)
      if (path !== join(location(), "shiye.db")) throw new NoteWriteError("存储位置已变更，请重试")
      conn.exec("COMMIT")
    } finally {
      conn.close() // SQLite rolls back an uncommitted transaction on close.
    }
  },
}
function connectionPort(conn: DatabaseSync) {
  const tx: DatabasePort = {
    async getFirstAsync<T>(sql: string, ...args: SQLInputValue[]) {
      return (conn.prepare(sql).get(...args) as T | undefined) ?? null
    },
    async getAllAsync<T>(sql: string, ...args: SQLInputValue[]) {
      return conn.prepare(sql).all(...args) as T[]
    },
    async runAsync(sql: string, ...args: SQLInputValue[]) {
      const r = conn.prepare(sql).run(...args)
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) }
    },
    withExclusiveTransactionAsync: nested => nested(tx),
    async execAsync(sql: string) { conn.exec(sql) }, serializeAsync: deny,
  }
  return tx
}

const localPath = join(dir, "mcp-access.db")
closeSync(openSync(localPath, "a", 0o600))
const local = new DatabaseSync(localPath)
local.exec("PRAGMA busy_timeout=3000")
const store = accessStore(connectionPort(local))
const repo = new DocumentRepository(port)
// An explicitly supplied key, including an empty one, always overrides legacy access.
const key = process.env.YUMO_MCP_KEY
const digest = key === undefined ? undefined : await keyDigest(key)
const legacyWrite = process.env.YUMO_MCP_WRITE === "1"
const server = createNoteServer(createKnowledgeApi(repo), digest || legacyWrite ? noteWriter(writable) : undefined, {
  repo, store, transport: "stdio",
  resolve: async () => digest ? store.resolve(digest) : legacyClient("stdio", legacyWrite),
})
server.onclose = () => { db?.close(); local.close() }
await server.connect(new StdioServerTransport())
