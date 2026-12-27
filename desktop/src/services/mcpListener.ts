import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"
import { db, mcpLocalDb } from "../platform/native"
import { changed, repo } from "./data"
import { noteWriter } from "./noteMcpWrite"
import { accessStore } from "./mcpAccess"
import type { HttpMessage } from "./noteMcpHttp"

export const localAccess = accessStore(mcpLocalDb)

// Keep the handler alive when the settings tab is closed.
export function listenForMcp() {
  return listen<HttpMessage>("mcp-http-request", async ({ payload }) => {
    let reply
    try {
      const { handleMcpHttp } = await import("./noteMcpHttp")
      const { legacyClient } = await import("./noteMcp")
      const client = payload.clientHash == null
        ? legacyClient("HTTP", payload.writable === true)
        : await localAccess.resolve(payload.clientHash)
      reply = client ? await handleMcpHttp(payload, undefined,
        client.mode === "read" ? undefined : noteWriter(db, changed),
        { repo, store: localAccess, transport: "HTTP", resolve: async () => client })
        : { status: 404, body: "" }
    } catch {
      reply = { status: 500, body: JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "笔记 MCP 处理失败" } }) }
    }
    await invoke("mcp_http_reply", { id: payload.id, reply })
  }, { target: "main" })
}

export const mcpHttpUrl = () => invoke<string | null>("mcp_http_url")
export const setMcpHttp = (port: number | null) => invoke<void>("set_mcp_http", { port })

export const mcpWriteUrl = (enabled?: boolean) => invoke<string | null>("mcp_write_url", { enabled })
