import { invoke, convertFileSrc, isTauri } from "@tauri-apps/api/core"
import { open, save } from "@tauri-apps/plugin-dialog"
import type { DatabasePort, FileStore, SecretStore, HttpTransport } from "@yumo/core/ports.ts"
export { isTauri }
class NativeDatabase implements DatabasePort {
  private tail: Promise<unknown> = Promise.resolve()
  constructor(
    readonly handle = "main",
    private readonly inTransaction = false,
  ) {}
  private queue<T>(job: () => Promise<T>): Promise<T> {
    if (this.inTransaction) return job()
    const result = this.tail.then(job)
    this.tail = result.catch(() => {})
    return result
  }
  private call<T>(action: string, sql?: string, params: unknown[] = []) {
    return invoke<T>("db", { action, sql, params, handle: this.handle })
  }
  getAllAsync<T>(sql: string, ...params: unknown[]) {
    return this.queue(() => this.call<T[]>("query", sql, params))
  }
  async getFirstAsync<T>(sql: string, ...params: unknown[]) {
    return (await this.getAllAsync<T>(sql, ...params))[0] ?? null
  }
  runAsync(sql: string, ...params: unknown[]) {
    return this.queue(() => this.call<{ changes: number; lastInsertRowId: number }>("run", sql, params))
  }
  execAsync(sql: string) {
    return this.queue(() => this.call<void>("exec", sql))
  }
  withExclusiveTransactionAsync(task: (tx: DatabasePort) => Promise<void>) {
    // Repository operations inside a bulk import share its outer commit/rollback.
    if (this.inTransaction) return task(this)
    return this.queue(async () => {
      await this.call("exec", "BEGIN IMMEDIATE")
      try {
        await task(new NativeDatabase(this.handle, true))
        await this.call("exec", "COMMIT")
      } catch (e) {
        await this.call("exec", "ROLLBACK").catch(() => {})
        throw e
      }
    })
  }
  serializeAsync() {
    return this.queue(async () => new Uint8Array(await this.call<number[]>("snapshot")))
  }
  close() {
    return this.queue(() => this.call("close"))
  }
}
export const db = new NativeDatabase()
export const mcpLocalDb: Pick<DatabasePort, "getAllAsync" | "getFirstAsync" | "runAsync" | "execAsync"> = new NativeDatabase("mcp-local")
export async function openDatabase(path: string) {
  return new NativeDatabase(await invoke<string>("db", { action: "open", sql: path }))
}
async function writeBinary(path: string, bytes: Uint8Array, external = false) {
  if (path.includes("\0")) throw Error("文件路径无效")
  const name = new TextEncoder().encode(path)
  const payload = new Uint8Array(2 + name.length + bytes.length)
  payload[0] = Number(external)
  payload.set(name, 1)
  payload.set(bytes, name.length + 2)
  await invoke("write_binary", payload)
}
export const files: FileStore = {
  async read(path) {
    if (path.startsWith("backups/") && path.endsWith(".zip"))
      return new Uint8Array(await invoke<ArrayBuffer>("read_backup", { path, external: false }))
    if (/^assets\/[a-f0-9]{64}$/.test(path)) {
      const bytes = new Uint8Array(await invoke<ArrayBuffer>("read_asset", { hash: path.slice(7) }))
      return bytes.length ? bytes : null
    }
    const data = await invoke<number[] | null>("file", { action: "read", path })
    return data ? new Uint8Array(data) : null
  },
  async writeAtomic(path, bytes) {
    if (bytes.length >= 1024 * 1024) return writeBinary(path, bytes)
    await invoke("file", { action: "write", path, bytes: Array.from(bytes) })
  },
}
export const removeFile = (path: string) => invoke("file", { action: "remove", path })
export const assetUrl = async (path: string) =>
  convertFileSrc(await invoke<string>("file", { action: "path", path }))
export const secrets: SecretStore = {
  get: (key) => invoke("secret", { action: "get", key }),
  set: async (key, value) => {
    await invoke("secret", { action: "set", key, value })
  },
  remove: async (key) => {
    await invoke("secret", { action: "remove", key })
  },
}
export async function chooseFile(extensions: string[]) {
  const path = await open({
    multiple: false,
    filters: [{ name: "文件", extensions }],
  })
  if (!path) return null
  return {
    name: path.split("/").pop()!,
    bytes: new Uint8Array(
      extensions.length === 1 && extensions[0] === "zip"
        ? await invoke<ArrayBuffer>("read_backup", { path, external: true })
        : await invoke<number[]>("external_file", { action: "read", path }),
    ),
  }
}
export async function saveFile(name: string, bytes: Uint8Array) {
  const path = await save({ defaultPath: name })
  if (!path) return false
  if (bytes.length >= 1024 * 1024) {
    await writeBinary(path, bytes, true)
    return true
  }
  await invoke("external_file", {
    action: "write",
    path,
    bytes: Array.from(bytes),
  })
  return true
}
export const printDocument = () => invoke("print_document")
export const nativeFetch: HttpTransport = async (url, init) => {
  const id = crypto.randomUUID()
  if (init.signal?.aborted) throw new DOMException("已取消", "AbortError")
  const data = init.body == null ? undefined
    : typeof init.body === "string" ? new TextEncoder().encode(init.body)
    : init.body instanceof Uint8Array ? init.body
    : init.body instanceof ArrayBuffer ? new Uint8Array(init.body)
    : new Uint8Array(await new Response(init.body).arrayBuffer())
  const header = new TextEncoder().encode(JSON.stringify({
    id, url, method: init.method ?? "GET", headers: Object.fromEntries(new Headers(init.headers).entries()),
    body: data !== undefined,
  }))
  const packet = new Uint8Array(header.length + 1 + (data?.length ?? 0))
  packet.set(header)
  if (data) packet.set(data, header.length + 1)
  if (init.signal?.aborted) throw new DOMException("已取消", "AbortError")
  const cancel = () => {
    void invoke("cancel_http", { id })
  }
  init.signal?.addEventListener("abort", cancel, { once: true })
  try {
    const raw = new Uint8Array(await invoke<ArrayBuffer>("http", packet))
    const end = raw.indexOf(0)
    if (end < 1) throw new Error("网络响应格式无效")
    const response = JSON.parse(new TextDecoder().decode(raw.subarray(0, end))) as {
      status: number; headers: Record<string, string>
    }
    if (init.signal?.aborted) throw new DOMException("已取消", "AbortError")
    return new Response(
      [204, 205, 304].includes(response.status) || init.method === "HEAD"
        ? null
        : raw.subarray(end + 1),
      { status: response.status, headers: response.headers },
    )
  } finally {
    init.signal?.removeEventListener("abort", cancel)
  }
}
