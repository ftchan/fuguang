import type { AiConfig, AiMessage } from "./ai"

export type Thinking = "disabled" | "low" | "high" | "max"
export interface ChatFile {
  id: string
  name: string
  image: boolean
  expiresAt: number
}

export function deepSeek(config: AiConfig) {
  try {
    return new URL(config.baseUrl).origin === "https://api.deepseek.com"
  } catch {
    return false
  }
}

export function supportsFiles(config: AiConfig) {
  return deepSeek(config) && config.model.trim() === "deepseek-flash"
}

export function thinkingOptions(config: AiConfig, effort: Thinking) {
  if (!deepSeek(config)) return {}
  if (effort === "disabled") return { thinking: { type: "disabled" } }
  return {
    thinking: { type: "enabled" },
    ...(config.format === "anthropic" ? { output_config: { effort } } : { reasoning_effort: effort }),
  }
}

export function completedHistory(messages: AiMessage[]) {
  const history: AiMessage[] = []
  for (let i = 1; i < messages.length; i++) {
    const question = messages[i - 1]
    const answer = messages[i]
    if (question.role === "user" && answer.role === "assistant" && !answer.error && answer.content.trim()) {
      history.push(question, answer)
    }
  }
  return history
}

export function fileSpec(file: Pick<File, "name" | "size">) {
  const image = /\.(jpe?g|png|webp|gif)$/i.test(file.name)
  const document = /\.(pdf|docx?|pptx?)$/i.test(file.name)
  const limit = image ? 64 : document ? 100 : 32
  if (!file.size || file.size > limit * 1024 ** 2) throw new Error(`${file.name} 不能为空且不能超过 ${limit} MiB`)
  return { image, purpose: document ? "text_recognition" : "user_data" }
}

export function chatMessages(history: AiMessage[], config: AiConfig, tools: boolean) {
  const anthropic = config.format === "anthropic"
  return history.map(({ role, content, files, reasoning, thinkingBlocks }) => {
    if (role === "user" && files?.length && supportsFiles(config)) {
      const blocks = files.filter(f => f.expiresAt > Date.now()).map(f => anthropic
        ? { type: f.image ? "image" : "document", source: { type: "file", file_id: f.id } }
        : { type: "file", file_id: f.id })
      if (blocks.length) return { role, content: [{ type: "text", text: content }, ...blocks] }
    }
    if (role === "assistant" && tools && deepSeek(config)) {
      if (anthropic && thinkingBlocks?.length) return { role, content: [...thinkingBlocks, { type: "text", text: content }] }
      if (!anthropic) return { role, content, reasoning_content: reasoning ?? "" }
    }
    return { role, content }
  })
}

export function readUsage(usage?: Record<string, number>) {
  if (!usage) return
  const input = usage.prompt_tokens ?? usage.input_tokens
  const output = usage.completion_tokens ?? usage.output_tokens
  if (Number.isFinite(input) && Number.isFinite(output)) return { input, output }
}

export function parseAnswer(text: string, json: boolean, truncated = false) {
  if (json && truncated) throw new Error("JSON 回答超出输出长度，请缩小问题范围后重试")
  if (!text.trim()) throw new Error("AI 返回了空内容，请调整问题后重试")
  if (!json) return { content: text.trim() }
  try {
    const value = JSON.parse(text)
    if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length) {
      if (Object.keys(value).length === 1 && typeof value.answer === "string" && !value.answer.trim()) {
        throw new Error()
      }
      return { content: text.trim(), output: value as Record<string, unknown> }
    }
  } catch { /* Report malformed or truncated output below. */ }
  throw new Error("返回的 JSON 对象不完整或格式错误，请缩短问题后重试")
}
