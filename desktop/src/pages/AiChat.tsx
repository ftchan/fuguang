import { accessStatus } from "../services/access"
import { AiWriteReview, type ReviewRequest } from "../components/AiWriteReview"
import { McpSettings } from "../components/McpSettings"
import { ListTime } from "../components/ListTime"
import { AiPaneDivider } from "../components/AiPaneDivider"
import { InkIllustration } from "../components/InkIllustration"
import { useEffect, useMemo, useRef, useState } from "react"
import { Button as HeroButton, Popover, SearchField } from "@heroui/react"
import { marked } from "marked"
import { Action, Icon, Sheet } from "../components/Design"
import { Input } from "../components/ui/input"
import { Label } from "../components/ui/label"
import { LibraryDropdown, LibraryMenuIcon } from "../components/LibraryDropdown"
import { ModalPresence } from "../components/ModalPresence"
import { SelectField } from "../components/SelectField"
import {
  DEFAULT_AI_CONFIG,
  TOOL_DISPLAY_NAMES,
  loadAiConfig,
  loadMcpEnabled,
  loadAiConversations,
  runAiTurn,
  uploadChatFile,
  saveAiConfig,
  saveAiConversations,
  testAiConnection,
  type AiConfig,
  type AiContextSelection,
  type AiConversation,
  type AiMessage,
  type AiToolRecord,
} from "../services/ai"
import { completedHistory, deepSeek, fileSpec, supportsFiles, type Thinking } from "../services/aiContext"
import { repo } from "../services/data"
import { useQuery } from "../services/hooks"

function sanitizeRenderedHtml(html: string): string {
  if (typeof DOMParser === "undefined") return html
  const doc = new DOMParser().parseFromString(html, "text/html")
  doc.querySelectorAll("script,style,iframe,object,embed,form,input,button,textarea,select").forEach((el) => el.remove())
  doc.querySelectorAll("*").forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      const value = attr.value.trim().toLowerCase()
      if (name.startsWith("on")) el.removeAttribute(attr.name)
      if ((name === "href" || name === "src") && /^(javascript|vbscript|data:text\/html)/i.test(value)) {
        el.removeAttribute(attr.name)
      }
    }
    if (el.tagName === "A") {
      el.setAttribute("rel", "noopener noreferrer")
      el.setAttribute("target", "_blank")
    }
  })
  return doc.body.innerHTML
}

function renderMarkdownSafe(source: string): string {
  const raw = marked.parse(source, { async: false, gfm: true, breaks: true })
  return sanitizeRenderedHtml(typeof raw === "string" ? raw : "")
}

function markdownAnswer(message: AiMessage) {
  const output = message.output
  if (!output) return message.content
  return Object.keys(output).length === 1 && typeof output.answer === "string" ? output.answer : null
}

function createEmptyConversation(context: AiContextSelection = { libraryIds: [], noteIds: [] }): AiConversation {
  const now = Date.now()
  return {
    id: crypto.randomUUID(),
    title: "新对话",
    createdAt: now,
    updatedAt: now,
    context,
    messages: [],
  }
}

const thinkingLevels = [
  { value: "disabled", label: "关闭" },
  { value: "low", label: "轻度" },
  { value: "high", label: "深度" },
  { value: "max", label: "最大" },
] as const

function ThinkingSlider({ value, disabled, onChange }: {
  value: Thinking
  disabled: boolean
  onChange(value: Thinking): void
}) {
  const index = thinkingLevels.findIndex(level => level.value === value)
  const current = thinkingLevels[index]?.label ?? "深度"
  return (
    <Popover>
      <HeroButton variant="ghost" className="ai-effort-trigger" isDisabled={disabled}
        aria-label={`思考程度，当前${current}`}>
        {current}<Icon name="chevron" size={13}/>
      </HeroButton>
      <Popover.Content placement="top end" offset={8}>
        <Popover.Dialog className="ai-effort-panel" aria-label="思考程度">
          <strong>思考程度</strong>
          <div className="ai-effort-track">
            <div className="ai-effort-rail" aria-hidden="true">
              <span style={{ width: `${index * 100 / (thinkingLevels.length - 1)}%` }}/>
              {thinkingLevels.map((level, i) => <i key={level.value} data-active={i <= index}/>)}
            </div>
            <input type="range" min={0} max={thinkingLevels.length - 1} step={1} value={index}
              aria-label="思考程度" aria-valuetext={current} disabled={disabled}
              onChange={e => onChange(thinkingLevels[e.currentTarget.valueAsNumber].value)}/>
          </div>
          <div className="ai-effort-labels">
            {thinkingLevels.map(level => (
              <button key={level.value} type="button" disabled={disabled}
                aria-pressed={level.value === value} onClick={() => onChange(level.value)}>
                {level.label}
              </button>
            ))}
          </div>
        </Popover.Dialog>
      </Popover.Content>
    </Popover>
  )
}

export function AiChat({
  notify,
}: {
  notify(message: string): void
}) {
  const [conversations, setConversationList] = useState<AiConversation[]>([])
  const latestConversations = useRef<AiConversation[]>([])
  const setConversations = (list: AiConversation[]) => {
    latestConversations.current = list
    setConversationList(list)
  }
  const [pinsCollapsed, setPinsCollapsed] = useState(false)
  const [recentCollapsed, setRecentCollapsed] = useState(false)
  const groups = [
    { id: "ai-pinned-list", label: "置顶", items: conversations.filter(c => c.pinned),
      collapsed: pinsCollapsed, setCollapsed: setPinsCollapsed },
    { id: "ai-recent-list", label: "最近", items: conversations.filter(c => !c.pinned),
      collapsed: recentCollapsed, setCollapsed: setRecentCollapsed },
  ] as const
  const [activeId, setActiveId] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)
  const [modelConfig, setConfig] = useState<AiConfig>(DEFAULT_AI_CONFIG)
  const mcp = useQuery(loadMcpEnabled)
  const config = { ...modelConfig, enableTools: mcp.data ?? false }

  const [attachment, setAttachment] = useState<File | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  useEffect(() => setAttachment(null), [activeId, modelConfig])
  const [draft, setDraft] = useState("")
  const [composing, setComposing] = useState(false)
  const [sending, setSending] = useState(false)
  const [review, setReview] = useState<ReviewRequest>()
  const [liveTools, setLiveTools] = useState<AiToolRecord[]>([])
  const abortRef = useRef<AbortController | null>(null)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const [mcpOpen, setMcpOpen] = useState(false)
  const [configOpen, setConfigOpen] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [convMenu, setConvMenu] = useState<{ conv: AiConversation; anchor: HTMLElement } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<AiConversation | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [renameTarget, setRenameTarget] = useState<AiConversation | null>(null)
  const [renameValue, setRenameValue] = useState("")

  const librariesQuery = useQuery(() => repo.libraries())
  const notesQuery = useQuery(() => repo.summaries({ presentation: "note" }))

  const libraries = librariesQuery.data ?? []
  const notes = useMemo(() => (notesQuery.data ?? []).filter((n): n is typeof n & { knowledgeBaseId: string } => n.knowledgeBaseId !== null), [notesQuery.data])
  const libraryNameMap = useMemo(() => new Map(libraries.map((l) => [l.id, l.name])), [libraries])
  const noteTitleMap = useMemo(() => new Map(notes.map((n) => [n.id, n.title || "无标题笔记"])), [notes])

  useEffect(() => {
    let active = true
    Promise.all([loadAiConfig(), loadAiConversations()])
      .then(([cfg, list]) => {
        if (!active) return
        setConfig(cfg)
        if (list.length) {
          setConversations(list)
          setActiveId(list[0].id)
        } else {
          const initial = createEmptyConversation()
          setConversations([initial])
          setActiveId(initial.id)
        }
        setLoaded(true)
      })
      .catch((err) => {
        if (!active) return
        notify(`读取 AI 数据失败：${String(err)}`)
        setLoaded(true)
      })
    return () => {
      active = false
      abortRef.current?.abort()
    }
  }, [])

  const persistConversations = (next: AiConversation[]) => {
    const sorted = [...next].sort((a, b) => b.updatedAt - a.updatedAt)
    setConversations(sorted)
    void saveAiConversations(sorted).catch((err) => notify(`保存对话失败：${String(err)}`))
  }

  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeId) ?? conversations[0] ?? null,
    [conversations, activeId],
  )

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" })
  }, [activeConversation?.messages.length, sending, liveTools.length])

  const updateActiveConversation = (updater: (conv: AiConversation) => AiConversation) => {
    if (!activeConversation) return
    persistConversations(conversations.map((c) => (c.id === activeConversation.id ? updater(c) : c)))
  }

  const startNewConversation = () => {
    if (sending) return
    const next = createEmptyConversation()
    persistConversations([next, ...conversations])
    setRecentCollapsed(false)
    setActiveId(next.id)
    setDraft("")
    textareaRef.current?.focus()
  }

  const deleteConversation = async () => {
    if (!deleteTarget || deleting || sending) return
    const remaining = conversations.filter(c => c.id !== deleteTarget.id)
    if (!remaining.length) remaining.push(createEmptyConversation())
    setDeleting(true)
    try {
      await saveAiConversations(remaining)
      setConversations(remaining)
      if (activeId === deleteTarget.id) setActiveId(remaining[0].id)
      setDeleteTarget(null)
      notify("已删除对话")
    } catch (error) {
      notify(`删除对话失败：${String(error)}`)
    } finally {
      setDeleting(false)
    }
  }

  const updateContext = (context: AiContextSelection) => {
    updateActiveConversation((conv) => ({ ...conv, context }))
  }

  const removeContextLibrary = (id: string) => {
    if (!activeConversation) return
    updateContext({
      ...activeConversation.context,
      libraryIds: activeConversation.context.libraryIds.filter((item) => item !== id),
    })
  }

  const removeContextNote = (id: string) => {
    if (!activeConversation) return
    updateContext({
      ...activeConversation.context,
      noteIds: activeConversation.context.noteIds.filter((item) => item !== id),
    })
  }

  const isConfigured = !!(config.format && config.baseUrl.trim() && config.apiKey.trim() && config.model.trim())

  const sendMessage = async () => {
    const content = draft.trim()
    if (!content || sending || !activeConversation) return
    if (!isConfigured) {
      notify("请先配置 AI 接口协议、地址、密钥和模型")
      setConfigOpen(true)
      return
    }

    setSending(true)
    setLiveTools([])

    const controller = new AbortController()
    abortRef.current = controller

    // A reply can arrive after the user pinned or renamed a conversation.
    const appendReply = (reply: AiMessage) => {
      persistConversations(latestConversations.current.map(c => c.id === activeConversation.id
        ? { ...c, updatedAt: Date.now(), messages: [...c.messages, reply] }
        : c))
    }
    let records: AiToolRecord[] = []
    let submitted = false
    try {
      const files = attachment ? [await uploadChatFile(config, attachment, controller.signal)] : undefined
      controller.signal.throwIfAborted()
      const userMsg: AiMessage = {
        id: crypto.randomUUID(),
        role: "user",
        content,
        files,
        createdAt: Date.now(),
      }
      const autoTitle =
        activeConversation.messages.length === 0 && activeConversation.title === "新对话"
          ? content.replace(/\s+/g, " ").slice(0, 22)
          : activeConversation.title
      const nextMessages = [...activeConversation.messages, userMsg]
      const updatedConv: AiConversation = {
        ...activeConversation,
        title: autoTitle,
        updatedAt: Date.now(),
        messages: nextMessages,
      }
      persistConversations(latestConversations.current.map(c => c.id === updatedConv.id
        ? { ...c, title: c.title === activeConversation.title ? autoTitle : c.title, messages: nextMessages, updatedAt: updatedConv.updatedAt }
        : c))
      submitted = true
      setDraft("")
      setAttachment(null)
      const result = await runAiTurn({
        config,
        thinking: updatedConv.thinking,
        history: nextMessages,
        context: updatedConv.context,
        signal: controller.signal,
        onToolProgress: next => { records = next; setLiveTools(next) },
        approveWrite: preview => new Promise<boolean>(resolve => {
          const { signal } = controller
          if (signal.aborted) return resolve(false)
          let done = false
          const abort = () => decide(false)
          const decide = (ok: boolean) => {
            if (done) return
            done = true
            signal.removeEventListener("abort", abort)
            setReview(undefined)
            resolve(ok && !signal.aborted)
          }
          signal.addEventListener("abort", abort, { once: true })
          setReview({ preview, decide })
        }),
      })
      controller.signal.throwIfAborted()
      const assistantMsg: AiMessage = {
        id: crypto.randomUUID(),
        role: "assistant",
        ...result,
        toolCalls: result.toolCalls.length ? result.toolCalls : undefined,
        createdAt: Date.now(),
      }
      appendReply(assistantMsg)
    } catch (error) {
      if ((error as Error)?.name === "AbortError" || String(error).includes("请求已取消")) {
        const committed = records.some(t => t.writtenId)
        if (committed) appendReply({ id: crypto.randomUUID(), role: "assistant", content: "",
          error: "已停止生成，已确认的写入仍然保留。", toolCalls: records, createdAt: Date.now() })
        notify(committed ? "已停止生成，已确认的写入仍然保留" : "已停止生成")
      } else {
        const errorText = error instanceof Error ? error.message : String(error)
        if (!submitted) return notify(`附件上传失败：${errorText}`)
        const errorMsg: AiMessage = {
          id: crypto.randomUUID(),
          role: "assistant",
          content: "",
          error: records.some(t => t.writtenId) ? errorText + "。已确认的写入仍然保留。" : errorText,
          toolCalls: records.length ? records : undefined,
          createdAt: Date.now(),
        }
        appendReply(errorMsg)
      }
    } finally {
      abortRef.current = null
      setSending(false)
      setLiveTools([])
    }
  }

  const conversationRow = (conv: AiConversation) => (
    <div
      key={conv.id}
      className={`ai-conv-row ${activeConversation?.id === conv.id ? "selected" : ""}`}
    >
      <Action
        className="ai-conv-select"
        onClick={() => {
          if (sending) return
          setActiveId(conv.id)
        }}
      >
        <span className="ai-conv-title">{conv.title || "新对话"}</span>
        <span className="ai-conv-meta">
          {conv.messages.length ? `${conv.messages.length} 条消息 · ` : ""}
          <ListTime value={conv.updatedAt}/>
        </span>
      </Action>
      <Action
        className="ai-conv-more"
        label="对话操作"
        aria-haspopup="menu"
        onClick={(e) => setConvMenu({ conv, anchor: e.currentTarget })}
      >
        <Icon name="more" size={14} />
      </Action>
    </div>
  )

  const selectedLibCount = activeConversation?.context.libraryIds.length ?? 0
  const selectedNoteCount = activeConversation?.context.noteIds.length ?? 0
  const totalSelectedCount = selectedLibCount + selectedNoteCount

  const history = useMemo(() => completedHistory(activeConversation?.messages ?? []), [activeConversation?.messages])
  const usage = history.at(-1)?.usage
  const knownWindow = deepSeek(config) && /^(deepseek-flash|deepseek-v4-pro)$/.test(config.model.trim())
  const percent = knownWindow && usage ? Math.min(100, usage.input / 10000) : null
  const contextLabel = `上下文 · ${history.length / 2} 轮对话${knownWindow ? " · 1M tokens" : ""}`
  const fileCount = supportsFiles(config) ? history.reduce((count, msg) =>
    count + (msg.files?.filter(f => f.expiresAt > Date.now()).length ?? 0), 0) : 0

  return (
    <main className="ai-workspace">
      <aside className="ai-conversations" aria-label="AI 对话列表">
        <header className="ai-conversations-header">
          <h1>AI 对话</h1>
          <HeroButton className="ai-new-conversation" variant="secondary" size="sm" isDisabled={!loaded || sending} onPress={startNewConversation}>
            <Icon name="memo" size={16}/>新建对话
          </HeroButton>
        </header>

        <div className="ai-conversations-list">
          {!loaded ? (
            <div className="ai-conversations-empty">正在加载对话…</div>
          ) : !conversations.length ? (
            <div className="ai-conversations-empty">点击「新建对话」开始聊天</div>
          ) : groups.map(({ id, label, items, collapsed, setCollapsed }) => items.length > 0 && (
            <div className="ai-conv-section" key={id}>
              <button type="button" className="ai-conv-toggle" aria-expanded={!collapsed}
                aria-controls={id} onClick={() => setCollapsed(value => !value)}>
                {label}<span>{items.length}</span>
                <Icon name="chevron" size={14}/>
              </button>
              <div id={id} className="ai-conv-group" hidden={collapsed}>
                {items.map(conversationRow)}
              </div>
            </div>
          ))}
        </div>
      </aside>
      <AiPaneDivider/>

      <section className="ai-chat-pane" aria-label="AI 对话窗口">
        <header className="ai-chat-header">
          <div className="ai-chat-header-copy">
            <h2>{activeConversation?.title || "新对话"}</h2>
          </div>
          <div className="ai-chat-header-actions">
            <button type="button" className="ai-model-pill ai-mcp-status" aria-haspopup="dialog"
              data-enabled={config.enableTools} onClick={() => setMcpOpen(true)}
              title={mcp.error ? "读取设置失败" : mcp.data === undefined ? "正在读取设置…" : config.enableTools ? "本地资料检索已开启" : "本地资料检索已关闭"}>
              <span>笔记 MCP</span>
            </button>
            <button type="button" className="ai-model-pill" aria-label="AI 接口配置"
              title={isConfigured ? config.model : "配置模型"} onClick={() => setConfigOpen(true)}>
              <Icon name="settings" size={16}/>
            </button>
          </div>
        </header>

        <div className="ai-messages">
          <div className="ai-messages-inner">
            {!activeConversation?.messages.length ? (
              <div className="ai-welcome">
                <InkIllustration scene="ai"/>
                <h3>想了解笔记里的什么？</h3>
                <div className="ai-quick-prompts">
                  {[
                    ["总结知识库", "帮我总结当前知识库的主要内容"],
                    ["最近更新", "查找我最近更新的 5 篇笔记并列出要点"],
                    ["回顾本周", "回顾我最近一周记录的小记，提炼待办与灵感"],
                  ].map(([label, prompt]) => (
                    <Action
                      key={prompt}
                      className="ai-quick-prompt"
                      onClick={() => { setDraft(prompt); textareaRef.current?.focus() }}
                    >
                      {label}
                    </Action>
                  ))}
                </div>
              </div>
            ) : (
              activeConversation.messages.map((msg) => (
                <div key={msg.id} className={`ai-message ${msg.role}`}>
                  {msg.role === "assistant" && !!msg.toolCalls?.length && (
                    <details className="ai-tool-trace">
                      <summary>
                        <Icon name="search" size={13} />
                        本地操作 · {msg.toolCalls.length} 项{msg.toolCalls.some(t => t.writtenId) && " · 已写入"}
                      </summary>
                      <div className="ai-tool-trace-list">
                        {msg.toolCalls.map((tool) => (
                          <div className="ai-tool-trace-item" key={tool.id}>
                            <strong>{TOOL_DISPLAY_NAMES[tool.name] ?? tool.name}</strong>
                            <span>{tool.summary}</span>
                          </div>
                        ))}
                      </div>
                    </details>
                  )}
                  {msg.error ? (
                    <div className="ai-message-error">{msg.error}</div>
                  ) : msg.role === "user" ? (
                    <div className="ai-message-bubble">
                      {msg.files?.map(f => <div className="ai-file-name" key={f.id}><Icon name="file" size={14} />
                        {f.name}{f.expiresAt <= Date.now() ? "（已过期）" : !supportsFiles(config) ? "（当前模型不引用）" : ""}
                      </div>)}
                      {msg.content}
                    </div>
                  ) : (
                    <>
                      {msg.output && markdownAnswer(msg) === null ? <pre className="ai-message-bubble ai-json">{msg.content}</pre> : <div
                        className="ai-message-bubble ai-markdown"
                        dangerouslySetInnerHTML={{ __html: renderMarkdownSafe(markdownAnswer(msg) ?? msg.content) }}
                      />}
                      <div className="ai-message-actions">
                        <Action
                          onClick={() => {
                            void navigator.clipboard.writeText(markdownAnswer(msg) ?? msg.content).then(
                              () => notify("已复制回答"),
                              () => notify("复制失败"),
                            )
                          }}
                        >
                          <Icon name="copy" size={13} />
                          复制
                        </Action>
                      </div>
                    </>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="ai-message assistant">
                {!!liveTools.length && (
                  <details className="ai-tool-trace" open>
                    <summary>
                      <Icon name="search" size={13} />
                      本地操作（{liveTools.length}）
                    </summary>
                    <div className="ai-tool-trace-list">
                      {liveTools.map((tool) => (
                        <div className="ai-tool-trace-item" key={tool.id}>
                          <strong>{TOOL_DISPLAY_NAMES[tool.name] ?? tool.name}</strong>
                          <span>{tool.summary}</span>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
                <div className="ai-thinking">{attachment ? "正在上传并解析附件…" : "正在整理回答…"}</div>
              </div>
            )}
            <div ref={messagesEndRef} />
          </div>
        </div>

        <div className="ai-composer-wrap">
          {activeConversation && (
            <div className="ai-context-strip" role="group" aria-label="对话资料">
              <button type="button" className="ai-context-picker" aria-haspopup="dialog"
                title="选择知识库或笔记" onClick={() => setPickerOpen(true)}>
                <Icon name="folder" size={15} />
                关联资料
              </button>
              {totalSelectedCount > 0 && (
                <div className="ai-context-tags" key={activeConversation.id}>
                  {activeConversation.context.libraryIds.map((id) => (
                    <span className="ai-context-chip" key={`lib-${id}`}>
                      <Icon name="book" size={12} />
                      <span>{libraryNameMap.get(id) ?? "已删除知识库"}</span>
                      <button type="button" aria-label="移除知识库" onClick={() => removeContextLibrary(id)}>
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  ))}
                  {activeConversation.context.noteIds.map((id) => (
                    <span className="ai-context-chip" key={`note-${id}`}>
                      <Icon name="file" size={12} />
                      <span>{noteTitleMap.get(id) ?? "已删除笔记"}</span>
                      <button type="button" aria-label="移除笔记" onClick={() => removeContextNote(id)}>
                        <Icon name="close" size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="ai-composer">
            {attachment && <div className="ai-file-preview">
              <span className="ai-context-chip"><Icon name="file" size={13}/><span>{attachment.name}</span>
                <button disabled={sending} aria-label="移除附件" onClick={() => setAttachment(null)}><Icon name="close" size={12}/></button>
              </span>
              <span>发送时上传至 DeepSeek，保留 30 天，文档解析可能收费</span>
            </div>}
            <textarea
              ref={textareaRef}
              readOnly={sending && !!attachment}
              value={draft}
              aria-label="输入问题，按 Enter 发送，Shift + Enter 换行" placeholder="输入问题…" title="Enter 发送，Shift + Enter 换行"
              onChange={(e) => setDraft(e.target.value)}
              onCompositionStart={() => setComposing(true)}
              onCompositionEnd={() => setComposing(false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !composing) {
                  e.preventDefault()
                  void sendMessage()
                }
              }}
            />
            <div className="ai-composer-footer">
              <HeroButton isIconOnly variant="ghost" className="ai-round" aria-label="添加附件"
                isDisabled={sending} onPress={() => {
                  if (supportsFiles(config)) fileInput.current?.click()
                  else notify("请先将模型切换到 deepseek-flash 再添加附件")
                }}>
                <Icon name="plus" size={19}/>
              </HeroButton>
              <input hidden type="file" ref={fileInput} aria-label="选择 DeepSeek 附件"
                onChange={e => {
                  const file = e.target.files?.[0]
                  e.target.value = ""
                  if (!file) return
                  try {
                    fileSpec(file)
                    setAttachment(file)
                  } catch (error) { notify((error as Error).message) }
                }}/>
              <div className="ai-composer-model">
                <Popover>
                  <HeroButton isIconOnly variant="ghost" className="ai-round" aria-label={contextLabel}>
                    <span className="ai-context-ring" title={contextLabel} style={percent === null ? undefined : {
                      background: `conic-gradient(var(--accent) ${percent}%, var(--border-strong) 0)`,
                    }}/>
                  </HeroButton>
                  <Popover.Content placement="top">
                    <Popover.Dialog aria-label="上下文详情" className="ai-context-details">
                      <strong>{contextLabel}</strong>
                      <span>已关联 {totalSelectedCount} 项资料 · {fileCount} 个文件</span>
                      {usage && <span>上次输入 {usage.input.toLocaleString()} · 输出 {usage.output.toLocaleString()} tokens</span>}
                    </Popover.Dialog>
                  </Popover.Content>
                </Popover>
                <button className="ai-model-name" title={isConfigured ? config.model : "配置模型"}
                  onClick={() => setConfigOpen(true)}>
                  {isConfigured ? config.model : "配置模型"}
                </button>
                {deepSeek(config) &&
                  <ThinkingSlider value={activeConversation?.thinking ?? "high"} disabled={sending}
                    onChange={thinking => updateActiveConversation(c => ({ ...c, thinking }))}/>
                }
              </div>
              <HeroButton isIconOnly className="ai-round ai-send" variant="primary"
                aria-label={sending ? "停止生成" : "发送"}
                isDisabled={!sending && !draft.trim()}
                onPress={() => sending ? abortRef.current?.abort() : void sendMessage()}>
                {sending ? <span className="ai-stop"/> : <Icon name="arrow" size={18}/>}
              </HeroButton>
            </div>
          </div>
        </div>
      </section>

      <ModalPresence>
        {convMenu && (
          <LibraryDropdown
            anchor={convMenu.anchor}
            title="对话操作"
            onClose={() => setConvMenu(null)}
          >
            <div className="sheet-actions">
              <Action role="menuitem" tabIndex={-1} className="library-menu-action"
                onClick={() => {
                  const target = convMenu.conv
                  persistConversations(conversations.map(c => c.id === target.id ? { ...c, pinned: !c.pinned } : c))
                  if (target.pinned) setRecentCollapsed(false)
                  else setPinsCollapsed(false)
                  setConvMenu(null)
                }}>
                <LibraryMenuIcon name="pin" />
                {convMenu.conv.pinned ? "取消置顶" : "置顶"}
              </Action>
              <Action
                role="menuitem"
                tabIndex={-1}
                className="library-menu-action"
                onClick={() => {
                  setRenameTarget(convMenu.conv)
                  setRenameValue(convMenu.conv.title)
                  setConvMenu(null)
                }}
              >
                <LibraryMenuIcon name="edit" />
                重命名
              </Action>
              <div className="library-menu-divider" />
              <Action
                role="menuitem"
                tabIndex={-1}
                className="library-menu-action danger"
                disabled={sending}
                onClick={() => {
                  setDeleteTarget(convMenu.conv)
                  setConvMenu(null)
                }}
              >
                <LibraryMenuIcon name="trash" />
                删除对话
              </Action>
            </div>
          </LibraryDropdown>
        )}
      </ModalPresence>

      <ModalPresence>
        {deleteTarget && (
          <Sheet title="删除对话？" kind="danger" closing={false} busy={deleting}
            onClose={() => setDeleteTarget(null)}
            submit={<Action className="primary-wide" disabled={deleting || sending}
              onClick={() => void deleteConversation()}>确认删除</Action>}>
            <p className="ai-delete-message">删除「{deleteTarget.title || "新对话"}」后，其中的消息将无法恢复。</p>
          </Sheet>
        )}
      </ModalPresence>

      <ModalPresence>
        {renameTarget && (
          <Sheet title="重命名对话"
          submit={
            <Action
              className="primary-wide"
              disabled={!renameValue.trim()}
              onClick={() => {
                const nextTitle = renameValue.trim()
                persistConversations(
                  conversations.map((c) => (c.id === renameTarget.id ? { ...c, title: nextTitle } : c)),
                )
                setRenameTarget(null)
                notify("重命名成功")
              }}
            >
              保存
            </Action>
          } closing={false} onClose={() => setRenameTarget(null)}>
            <Label className="field-label">
              对话名称
              <Input
                className="field-input"
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
              />
            </Label>

          </Sheet>
        )}
      </ModalPresence>

      <ModalPresence>
        {pickerOpen && activeConversation && (
          <ContextPickerSheet
            libraries={libraries}
            notes={notes}
            libraryNameMap={libraryNameMap}
            selection={activeConversation.context}
            onChange={updateContext}
            onClose={() => setPickerOpen(false)}
          />
        )}
      </ModalPresence>

      <ModalPresence>
        {review && <AiWriteReview {...review} />}
      </ModalPresence>
      <ModalPresence>
        {mcpOpen && (
          <Sheet title="笔记 MCP" width={720} closing={false} onClose={() => setMcpOpen(false)}>
            <div className="setting-page ai-mcp-settings">
              <McpSettings notify={notify} />
            </div>
          </Sheet>
        )}
      </ModalPresence>

      <ModalPresence>
        {configOpen && (
          <AiConfigSheet
            initial={config}
            notify={notify}
            onSaved={(saved) => {
              setConfig(saved)
              setConfigOpen(false)
            }}
            onClose={() => setConfigOpen(false)}
          />
        )}
      </ModalPresence>
    </main>
  )
}

function ContextPickerSheet({
  libraries,
  notes,
  libraryNameMap,
  selection,
  onChange,
  onClose,
}: {
  libraries: { id: string; name: string; description: string; count: number }[]
  notes: { id: string; title: string; knowledgeBaseId: string; tags: string[]; updatedAt: number }[]
  libraryNameMap: Map<string, string>
  selection: AiContextSelection
  onChange(next: AiContextSelection): void
  onClose(): void
}) {
  const [tab, setTab] = useState<"libraries" | "notes">("libraries")
  const [keyword, setKeyword] = useState("")
  const q = keyword.trim().toLocaleLowerCase()

  const filteredLibraries = libraries.filter(
    (l) => !q || l.name.toLocaleLowerCase().includes(q) || l.description.toLocaleLowerCase().includes(q),
  )
  const filteredNotes = notes.filter(
    (n) =>
      !q ||
      (n.title || "无标题笔记").toLocaleLowerCase().includes(q) ||
      (libraryNameMap.get(n.knowledgeBaseId) ?? "").toLocaleLowerCase().includes(q) ||
      n.tags.some((t) => t.toLocaleLowerCase().includes(q)),
  )

  const toggleLibrary = (id: string) => {
    const exists = selection.libraryIds.includes(id)
    onChange({
      ...selection,
      libraryIds: exists ? selection.libraryIds.filter((item) => item !== id) : [...selection.libraryIds, id],
    })
  }

  const toggleNote = (id: string) => {
    const exists = selection.noteIds.includes(id)
    onChange({
      ...selection,
      noteIds: exists ? selection.noteIds.filter((item) => item !== id) : [...selection.noteIds, id],
    })
  }

  return (
    <Sheet title="选择知识库或笔记"
          footer={
            <>
              <span className="ai-composer-hint">
                已选 {selection.libraryIds.length} 个知识库 · {selection.noteIds.length} 篇笔记
              </span>
              <div className="ai-picker-footer-actions">
                {(selection.libraryIds.length > 0 || selection.noteIds.length > 0) && (
                  <HeroButton variant="ghost" size="sm" onPress={() => onChange({ libraryIds: [], noteIds: [] })}>
                    清空
                  </HeroButton>
                )}
                <HeroButton variant="primary" size="sm" onPress={onClose}>
                  完成
                </HeroButton>
              </div>
            </>
          } closing={false} onClose={onClose}>
      <div className="ai-picker-modal">
        <div
          className="ai-picker-tabs"
          role="tablist"
          aria-label="资料类型"
          data-active-index={tab === "notes" ? "1" : "0"}
        >
          <span className="ai-picker-tab-thumb" aria-hidden="true" />
          <button
            type="button"
            role="tab"
            aria-selected={tab === "libraries"}
            className="ai-picker-tab"
            onClick={() => setTab("libraries")}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") setTab("notes")
            }}
          >
            <span>知识库</span>
            {selection.libraryIds.length > 0 && (
              <span className="ai-picker-tab-count">{selection.libraryIds.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "notes"}
            className="ai-picker-tab"
            onClick={() => setTab("notes")}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") setTab("libraries")
            }}
          >
            <span>笔记</span>
            {selection.noteIds.length > 0 && (
              <span className="ai-picker-tab-count">{selection.noteIds.length}</span>
            )}
          </button>
        </div>

        <SearchField aria-label="筛选资料" fullWidth value={keyword} onChange={setKeyword}>
          <SearchField.Group>
            <SearchField.SearchIcon><span><Icon name="search" size={16}/></span></SearchField.SearchIcon>
            <SearchField.Input placeholder={tab === "libraries" ? "筛选知识库…" : "按标题、知识库或标签筛选笔记…"} />
            <SearchField.ClearButton aria-label="清除筛选"><Icon name="close" size={14}/></SearchField.ClearButton>
          </SearchField.Group>
        </SearchField>

        <div className="ai-picker-list" role="listbox" aria-multiselectable="true" aria-label={tab === "libraries" ? "知识库列表" : "笔记列表"}>
          {tab === "libraries" ? (
            filteredLibraries.length ? (
              filteredLibraries.map((lib) => {
                const checked = selection.libraryIds.includes(lib.id)
                return (
                  <button
                    type="button"
                    role="option"
                    aria-selected={checked}
                    key={lib.id}
                    className={`ai-picker-item ${checked ? "selected" : ""}`}
                    onClick={() => toggleLibrary(lib.id)}
                  >
                    <span className="ai-picker-check" aria-hidden="true">
                      {checked && <Icon name="check" size={12} />}
                    </span>
                    <div className="ai-picker-copy">
                      <strong>{lib.name}</strong>
                      <small>{lib.description || `${lib.count} 篇笔记`}</small>
                    </div>
                  </button>
                )
              })
            ) : (
              <div className="ai-conversations-empty">没有匹配的知识库</div>
            )
          ) : filteredNotes.length ? (
            filteredNotes.map((note) => {
              const checked = selection.noteIds.includes(note.id)
              const title = note.title || "无标题笔记"
              return (
                <button
                  type="button"
                  role="option"
                  aria-selected={checked}
                  key={note.id}
                  className={`ai-picker-item ${checked ? "selected" : ""}`}
                  onClick={() => toggleNote(note.id)}
                >
                  <span className="ai-picker-check" aria-hidden="true">
                    {checked && <Icon name="check" size={12} />}
                  </span>
                  <div className="ai-picker-copy">
                    <strong>{title}</strong>
                    <small>
                      {libraryNameMap.get(note.knowledgeBaseId) ?? "知识库"} · <ListTime value={note.updatedAt}/>
                      {note.tags.length ? ` · ${note.tags.join(" / ")}` : ""}
                    </small>
                  </div>
                </button>
              )
            })
          ) : (
            <div className="ai-conversations-empty">没有匹配的笔记</div>
          )}
        </div>


      </div>
    </Sheet>
  )
}

function AiConfigSheet({
  initial,
  notify,
  onSaved,
  onClose,
}: {
  initial: AiConfig
  notify(message: string): void
  onSaved(config: AiConfig): void
  onClose(): void
}) {
  const [format, setFormat] = useState(initial.format)
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl)
  const [apiKey, setApiKey] = useState(initial.apiKey)
  const [model, setModel] = useState(initial.model)
  const [showKey, setShowKey] = useState(false)
  const access = useQuery(accessStatus)
  const [busy, setBusy] = useState(false)

  const currentConfig = (): AiConfig => ({
    format,
    baseUrl: baseUrl.trim(),
    apiKey: apiKey.trim(),
    model: model.trim(),
    enableTools: initial.enableTools,
  })

  const handleTest = async () => {
    if (busy) return
    setBusy(true)
    try {
      const reply = await testAiConnection(currentConfig())
      notify(`连接成功：${reply.slice(0, 40)}`)
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  const handleSave = async () => {
    if (busy) return
    setBusy(true)
    try {
      const next = currentConfig()
      await saveAiConfig(next)
      notify("AI 接口配置已保存")
      onSaved(next)
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet title="AI 接口配置" busy={busy}
          footer={
            <>
              <HeroButton variant="outline" isDisabled={busy} onPress={() => void handleTest()}>
                测试连接
              </HeroButton>
              <HeroButton variant="secondary" isDisabled={busy} onPress={onClose}>
                取消
              </HeroButton>
              <HeroButton variant="primary" isDisabled={busy} onPress={() => void handleSave()}>
                保存配置
              </HeroButton>
            </>
          } closing={false} onClose={onClose}>
      <div className="ai-config-form">
        <div className="field-label">
          <span>接口协议</span>
          <SelectField
            label="接口协议"
            placeholder="请选择接口协议"
            value={format}
            options={[
              { value: "openai", label: "OpenAI 兼容" },
              { value: "anthropic", label: "Anthropic" },
            ]}
            onChange={value => { if (value === "openai" || value === "anthropic") setFormat(value) }}
          />
        </div>

        <Label className="field-label">
          Base URL
          <Input
            className="field-input"
            value={baseUrl}
            autoCapitalize="none"
            spellCheck={false}
            placeholder="输入接口地址"
            onChange={(e) => setBaseUrl(e.target.value)}
          />
        </Label>

        <div className="field-label">
          <label htmlFor="ai-api-key">API Key</label>
          <div className="ai-secret">
            <Input id="ai-api-key" className="field-input" type={showKey ? "text" : "password"}
              value={apiKey} autoCapitalize="none" autoComplete="off" spellCheck={false}
              placeholder="输入 API Key" onChange={e => setApiKey(e.target.value)}/>
            <HeroButton isIconOnly variant="ghost" size="sm" aria-label={showKey ? "隐藏 API Key" : "显示 API Key"}
              aria-pressed={showKey} onPress={() => setShowKey(value => !value)}>
              <Icon name={showKey ? "eyeOff" : "eye"} size={16}/>
            </HeroButton>
          </div>
        </div>

        <p className="ai-credential-hint">
          {access.data === "enabled" ? "API Key 使用本机访问密码加密保存。" :
            "API Key 仅在本次运行中使用。要加密保存，请在「我的 → 访问密码」中开启启动验证。"}
          {!initial.apiKey && initial.baseUrl && " 旧版钥匙串中的密钥请重新填写。"}
        </p>
        <Label className="field-label">
          模型名称
          <Input
            className="field-input"
            value={model}
            autoCapitalize="none"
            spellCheck={false}
            placeholder="输入模型名称"
            onChange={(e) => setModel(e.target.value)}
          />
        </Label>
      </div>
    </Sheet>
  )
}
