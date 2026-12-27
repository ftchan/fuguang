// Test-only implementation of the IPC boundary. Production uses the Rust commands.
import { DatabaseSync, backup } from "node:sqlite"
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { randomUUID } from "node:crypto"
const root = await mkdtemp(join(tmpdir(), "yumo-desktop-test-"))
const connections = new Map([["main", new DatabaseSync(":memory:")]])
export const desktopFiles = new Map<string, Uint8Array>()
export const pick = { path: null as string | null }
const keys = new Map<string, string>()
export const isTauri = () => true
export const convertFileSrc = (s: string) => s
export const open = async () => pick.path
export const save = async () => pick.path
export async function invoke<T>(command: string, args: any): Promise<T> {
  const {
    action,
    sql,
    params = [],
    handle = "main",
    path,
    bytes,
    key,
    value,
  } = args
  if (command === "db") {
    if (action === "open") {
      const id = randomUUID(),
        location = join(root, id)
      await writeFile(location, desktopFiles.get(sql)!)
      connections.set(id, new DatabaseSync(location))
      return id as T
    }
    if (action === "close") {
      connections.get(handle)?.close()
      connections.delete(handle)
      return null as T
    }
    const conn = connections.get(handle)!
    if (action === "snapshot") {
      const file = join(root, randomUUID())
      await backup(conn, file)
      return [...(await readFile(file))] as T
    }
    if (action === "exec") {
      conn.exec(sql)
      return null as T
    }
    if (action === "run") {
      const result = conn.prepare(sql).run(...params)
      return {
        changes: Number(result.changes),
        lastInsertRowId: Number(result.lastInsertRowid),
      } as T
    }
    return JSON.parse(JSON.stringify(conn.prepare(sql).all(...params))) as T
  }
  if(command==="write_binary"){
    const end=args.indexOf(0,1)
    desktopFiles.set(new TextDecoder().decode(args.slice(1,end)),args.slice(end+1))
    return null as T
  }
  if(command==="read_backup")return desktopFiles.get(path)?.slice().buffer as T
  if (command === "read_asset") return (desktopFiles.get("assets/"+args.hash)?.slice().buffer ?? new ArrayBuffer(0)) as T
  if (command === "file" || command === "external_file") {
    if (action === "read")
      return (desktopFiles.has(path) ? [...desktopFiles.get(path)!] : null) as T
    if (action === "write") {
      desktopFiles.set(path, new Uint8Array(bytes))
      return null as T
    }
    if (action === "remove") {
      desktopFiles.delete(path)
      return null as T
    }
    return path as T
  }
  if (command === "secret") {
    if (action === "set") keys.set(key, value)
    if (action === "remove") keys.delete(key)
    return (keys.get(key) ?? null) as T
  }
  throw new Error(`Unexpected IPC: ${command}`)
}
export async function disposeDesktop() {
  for (const c of connections.values()) c.close()
  connections.clear()
  await rm(root, { recursive: true, force: true })
}
