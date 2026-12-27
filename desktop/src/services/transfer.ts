import { generateJSON } from "@tiptap/core"
import { MarkdownCodec } from "@yumo/core/domain/MarkdownCodec.ts"
import { readableHtml } from "@yumo/core/domain/ReadableExport.ts"
import type {
  Document,
  ContentEnvelope,
  ContentNode,
} from "@yumo/core/domain/document.ts"
import { extensions } from "../components/RichDocument"
import {
  chooseFile,
  saveFile,
  db,
  files,
  printDocument,
} from "../platform/native"
import { repo, changed, assetIds } from "./data"
export async function importDocument(libraryId = "inbox") {
  const file = await chooseFile(["md", "markdown", "html", "htm"])
  if (!file) return null
  const text = new TextDecoder().decode(file.bytes)
  let content: ContentEnvelope
  let warnings: string[] = []
  if (/\.html?$/i.test(file.name)) {
    const parsed = new DOMParser().parseFromString(text, "text/html")
    parsed
      .querySelectorAll("script,style,iframe,object,embed,form,link,meta")
      .forEach((e) => e.remove())
    for (const el of parsed.querySelectorAll("*"))
      for (const a of Array.from(el.attributes))
        if (
          a.name.startsWith("on") ||
          a.name === "style" ||
          ((a.name === "href" || a.name === "src") &&
            !/^(https?:\/\/|mailto:)/i.test(a.value))
        )
          el.removeAttribute(a.name)
    if (parsed.querySelector("img"))
      warnings.push("HTML 中的图片未导入，请从本机重新插入。")
    parsed
      .querySelectorAll("img")
      .forEach((e) => e.replaceWith(parsed.createTextNode("[图片未导入]")))
    content = {
      type: "richtext",
      schemaVersion: 1,
      payload: generateJSON(parsed.body.innerHTML, extensions) as ContentNode,
    }
  } else {
    const result = await new MarkdownCodec().decode(text)
    content = result.content
    warnings = result.report.warnings
  }
  const id = await repo.create(
    "note",
    libraryId,
    file.name.replace(/\.[^.]+$/, ""),
    content,
  )
  changed()
  return { id, warnings }
}
export async function exportDocument(doc: Document, format: "md" | "html") {
  const filename = (doc.title || "无标题笔记").replace(/[\\/:*?"<>|]/g, "_")
  const images: Record<string, string> = {}
  for (const id of assetIds(doc.content.payload)) {
    const row = await db.getFirstAsync<{ mime: string ; relative_path: string }>(
      "SELECT mime,relative_path FROM assets WHERE id=?",
      id,
    )
    if (row) {
      const bytes = await files.read(row.relative_path)
      if (bytes) {
        let raw = ""
        for (let i = 0; i < bytes.length; i += 8192)
          raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
        images[id] = `data:${row.mime};base64,${btoa(raw)}`
      }
    }
  }
  const result =
    format === "html"
      ? readableHtml([doc], images)
      : new MarkdownCodec().encode(
          doc.content,
          (id) => images[id] ?? `missing-asset-${id}`,
        )
  const value = "html" in result ? result.html : result.markdown
  await saveFile(`${filename}.${format}`, new TextEncoder().encode(value))
  return "warnings" in result ? result.warnings : result.report.warnings
}

export function clearPrintPreview() {
  document.getElementById("print-root")?.remove()
  document.body.classList.remove("printing-document")
}
export async function printNote(doc: Document) {
  clearPrintPreview()
  const images: Record<string, string> = {}
  for (const id of assetIds(doc.content.payload)) {
    const row = await db.getFirstAsync<{ mime: string ; relative_path: string }>(
      "SELECT mime,relative_path FROM assets WHERE id=?",
      id,
    )
    if (!row) continue
    const bytes = await files.read(row.relative_path)
    if (!bytes) continue
    let raw = ""
    for (let i = 0; i < bytes.length; i += 8192)
      raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
    images[id] = `data:${row.mime};base64,${btoa(raw)}`
  }
  const parsed = new DOMParser().parseFromString(
    readableHtml([doc], images).html,
    "text/html",
  )
  const root = document.createElement("section")
  root.id = "print-root"
  root.append(...Array.from(parsed.body.childNodes))
  document.body.append(root)
  document.body.classList.add("printing-document")
  await Promise.allSettled(
    Array.from(root.querySelectorAll("img")).map((img) => img.decode()),
  )
  await document.fonts.ready
  await new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  )
  window.addEventListener("afterprint", clearPrintPreview, { once: true })
  try {
    await printDocument()
  } catch (e) {
    clearPrintPreview()
    throw e
  }
}
