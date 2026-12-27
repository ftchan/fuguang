import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js"
import { createNoteServer, type ExternalAccess } from "./noteMcp"
import { knowledgeApi } from "./knowledgeApi"
import type { NoteWriter } from "./noteMcpWrite"

export interface HttpMessage {
  clientHash?: string | null
  writable?: boolean
  id: string
  headers: Record<string, string>
  body: string
}

// Stateless Streamable HTTP uses a fresh transport per POST. The Request is
// consumed in memory by the SDK and never sent over the network.
export async function handleMcpHttp({ headers, body }: HttpMessage, api = knowledgeApi, write?: NoteWriter, external?: ExternalAccess) {
  const server = createNoteServer(api, write, external)
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  try {
    await server.connect(transport)
    const request = new Request("http://127.0.0.1/mcp", { method: "POST", headers, body })
    const response = await transport.handleRequest(request)
    return { status: response.status, body: await response.text() }
  } finally {
    await server.close()
  }
}
