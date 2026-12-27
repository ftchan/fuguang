import { Action, Sheet } from "./Design"
import { TOOL_DISPLAY_NAMES } from "../services/ai"
import type { WritePreview } from "../services/aiWrite"

export interface ReviewRequest {
  preview: WritePreview
  decide(ok: boolean): void
}

export function AiWriteReview({ preview, decide }: ReviewRequest) {
  const { name, library, title, id, revision, before, after } = preview
  const memo = name.endsWith("_memo")
  const replace = name.startsWith("update_")
  const append = name === "append_note"
  const createLibrary = name === "create_library"
  const label = createLibrary ? "创建知识库" : memo ? "提交小记" : append ? "追加到草稿" : "保存草稿"
  return <Sheet title={"确认" + TOOL_DISPLAY_NAMES[name]} closing={false} onClose={() => decide(false)}
    submit={<Action variant={replace ? "destructive" : "default"} onClick={() => decide(true)}>{label}</Action>}>
    <div className="ai-write-review">
      <div>
        {library && <small>知识库 · {library}</small>}
        <strong>{title || "未命名"}</strong>
        {id && <small>{revision ? "版本 " + revision + " · " : "知识库 ID · "}{id}</small>}
      </div>
      {replace && <p>将替换整篇正文。原有附件、卡片和其他特殊内容可能丢失，原文预览仅显示 Markdown 可表达的部分。</p>}
      {before !== undefined && <details open={replace}>
        <summary>{memo ? "原小记" : "原草稿"}</summary>
        <pre>{before || "（空）"}</pre>
      </details>}
      {after && <div><small>{createLibrary ? "知识库简介" : append ? "追加内容" : "新正文"}</small><pre>{after}</pre></div>}
      {!createLibrary && <small>{memo ? "确认后直接提交正式小记。" : "仅保存草稿，不更改发布版本。"}图片保留为说明和路径。</small>}
    </div>
  </Sheet>
}
