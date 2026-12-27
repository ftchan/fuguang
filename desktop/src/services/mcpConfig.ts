export type ClientFormat = "url" | "codex" | "claude"

// Returned only to an explicit clipboard action. Never persist the issued key.
export function clientConfig(base: string, key: string, format: ClientFormat) {
  const url = new URL("/mcp/client/" + key, base).href
  if (format === "codex") return '[mcp_servers.yuji-notes]\nurl = ' + JSON.stringify(url)
  if (format === "claude") return JSON.stringify({ mcpServers: { "yuji-notes": { type: "http", url } } }, null, 2)
  return url
}
