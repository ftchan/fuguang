import { createKnowledgeApi, KNOWLEDGE_API_TOOLS, type KnowledgeApi } from "@yumo/core/api/knowledgeApi.ts"
import { repo } from "./data"

export const knowledgeApi: KnowledgeApi = createKnowledgeApi(repo)
export { KNOWLEDGE_API_TOOLS }

declare global {
  interface Window {
    __YUMO_KNOWLEDGE_API__?: KnowledgeApi
  }
}

if (typeof window !== "undefined") {
  window.__YUMO_KNOWLEDGE_API__ = knowledgeApi
}
