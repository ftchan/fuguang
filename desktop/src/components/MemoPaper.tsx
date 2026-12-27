import { Dropdown } from "./ui/action-menu";
import { editorShortcut, shortcutLabel } from "../services/shortcuts"
import { hasMemoContent } from "../services/memoContent";
import { memoCaretPosition } from "../services/memoCaret";
import { MemoTags } from "./MemoTags";
import { useEditorPreferences } from "../services/preferences";
import { useEffect, useRef, useState } from "react";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import type { ContentNode, Document } from "@yumo/core/domain/document.ts";
import { extractText } from "@yumo/core/domain/document.ts";
import { extensions } from "./editorExtensions";
import { executeToolbarCommand, handleToolbarScroll, keepToolbarSelection } from "./editorCommands";
import { Action, Icon, MemoTagEditor } from "./Design";
import {
  repo,
  registerFlush,
  beginEditing,
  saveDraft,
  storedContent,
  changed,
  importImage,
} from "../services/data";
// The composer is not a document until the user explicitly publishes it.
// Keep its draft outside the memo index so autosave cannot create a visible memo.
const defaultDraftKey = "yumo-memo-composer-draft-v1";
type ComposerDraft = {
  content: ContentNode;
  tags: string[];
  documentId?: string;
};
function readDraft(draftKey: string): ComposerDraft | null {
  const raw = localStorage.getItem(draftKey);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as ComposerDraft;
    if (
      value.content?.type === "doc" &&
      Array.isArray(value.tags) &&
      value.tags.every((tag) => typeof tag === "string")
    )
      return value;
  } catch {
    /* Preserve an unreadable draft rather than deleting it. */
  }
  return null;
}
export function MemoPaper({
  allTags,
  notify,
  draftKey = defaultDraftKey,
  onFocusRequested,
  onPublished,
  editingDocument,
  onCancel,
  variant = "paper",
}: {
  editingDocument?: Document;
  onCancel?(): void;
  allTags: string[];
  notify(s: string): void;
  draftKey?: string;
  variant?: "paper" | "document" | "docked";
  onFocusRequested?(): void;
  onPublished?(id: string): void;
}) {
  const preferences = useEditorPreferences((state) => state.value);
  const [initial] = useState(() => readDraft(draftKey) ?? (editingDocument ? { content: editingDocument.content.payload, tags: editingDocument.tags, documentId: editingDocument.id } : null));
  const [tags, setTags] = useState<string[]>(initial?.tags ?? []),
    [tagsOpen, setTagsOpen] = useState(false),
    [busy, setBusy] = useState(false);
  const editBase = useRef(editingDocument);
  const documentId = useRef(initial?.documentId),
    publishing = useRef(false),
    publishJob = useRef<Promise<void> | null>(null),
    dirty = useRef(false),
    tagRef = useRef(tags),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    flush = useRef<() => Promise<void>>(async () => {});
  tagRef.current = tags;
  const schedule = () => {
    dirty.current = true;
    clearTimeout(timer.current);
    if (editingDocument) {
      void flush.current().catch((e) => notify(String(e)));
      return;
    }
    timer.current = setTimeout(
      () => void flush.current().catch((e) => notify(String(e))),
      650,
    );
  };
  const editor = useEditor({
    extensions: extensions.filter(
      (extension) => extension.name !== "blockControls",
    ),
    enableInputRules: preferences.markdownShortcuts,
    content: initial?.content ?? "<p></p>",
    editorProps: {
      handleScrollToSelection: handleToolbarScroll,
      attributes: (state) => ({
        spellcheck: String(preferences.spellcheck),
        "aria-label": "小记内容",
        "data-empty": String(
          state.doc.childCount === 1 &&
            state.doc.firstChild?.content.size === 0,
        ),
        "data-placeholder": "此刻在想什么…",
      }),
    },
    onUpdate: ({ transaction }) => {
      if (transaction.docChanged) schedule();
    },
  });
  useEffect(() => {
    if (!editor || !onFocusRequested) return;
    editor.commands.focus("end");
    onFocusRequested();
  }, [editor, onFocusRequested]);
  const focusedEditor = useRef<typeof editor>(null);
  useEffect(() => {
    if (!editor || !editingDocument || focusedEditor.current === editor) return;
    focusedEditor.current = editor;
    editor.commands.focus(memoCaretPosition(editor.state.doc));
  }, [editor, editingDocument]);
  const cancel = () => {
    if (!editingDocument || publishing.current) return;
    clearTimeout(timer.current);
    dirty.current = false;
    localStorage.removeItem(draftKey);
    editor?.commands.setContent(editingDocument.content.payload, { emitUpdate: false });
    tagRef.current = [...editingDocument.tags];
    setTags([...editingDocument.tags]);
    setTagsOpen(false);
    onCancel?.();
  };
  const history = useEditorState({
    editor,
    selector: ({editor}) => ({undo: editor?.can().undo() ?? false, redo: editor?.can().redo() ?? false}),
  });
  const hasContent = useEditorState({
    editor,
    selector: ({ editor }) => editor ? hasMemoContent(editor.getJSON() as ContentNode) : false,
  });
  const words = useEditorState({
    editor,
    selector: ({ editor }) =>
      editor
        ? extractText(editor.getJSON() as ContentNode).replace(/\s/g, "").length
        : 0,
  });
  useEffect(() => {
    editor?.setOptions({ enableInputRules: preferences.markdownShortcuts });
    editor?.view.dom.setAttribute("spellcheck", String(preferences.spellcheck));
  }, [editor, preferences.markdownShortcuts, preferences.spellcheck]);
  const persist = () => {
    if (!editor) return;
    // Retain local image URLs for restoration; strip them when writing a document.
    localStorage.setItem(
      draftKey,
      JSON.stringify({
        content: editor.getJSON(),
        tags: tagRef.current,
        documentId: documentId.current,
      }),
    );
    dirty.current = false;
  };
  flush.current = async () => {
    clearTimeout(timer.current);
    if (dirty.current) persist();
    await publishJob.current;
  };
  useEffect(() => {
    const end = beginEditing(),
      off = registerFlush(() => flush.current());
    return () => {
      clearTimeout(timer.current);
      off();
      end();
    };
  }, []);
  const publish = async () => {
    if (publishing.current || !editor || !hasMemoContent(editor.getJSON() as ContentNode)) return;
    publishing.current = true;
    setBusy(true);
    editor.setEditable(false);
    const job = (async () => {
      clearTimeout(timer.current);
      persist();
      const content = storedContent(editor.getJSON() as ContentNode),
        title = extractText(content).slice(0, 80);
      if (!documentId.current) {
        documentId.current = await repo.create("memo", null, title, {
          type: "richtext",
          schemaVersion: 1,
          payload: content,
        });
        persist(); // A retry reuses this document if metadata or publishing fails.
      }
      const doc = editBase.current ?? await repo.get(documentId.current);
      if (!doc) throw new Error("待发布小记不存在或已删除");
      const saved = await saveDraft(doc, title, content);
      if (editingDocument) editBase.current = saved;
      await repo.metadata(saved.id, { tags: [...tagRef.current] });
      await repo.publish(saved.id, saved.revision);
      localStorage.removeItem(draftKey);
      documentId.current = undefined;
      dirty.current = false;
      clearTimeout(timer.current);
      editor.commands.setContent("<p></p>", { emitUpdate: false });
      setTags([]);
      tagRef.current = [];
      setTagsOpen(false);
      changed();
      notify(editingDocument ? "小记已更新" : "小记已发布");
      onPublished?.(saved.id);
    })();
    publishJob.current = job;
    try {
      await job;
    } catch (e) {
      notify(String(e));
    } finally {
      publishJob.current = null;
      if (!editor.isDestroyed) editor.setEditable(true);
      publishing.current = false;
      setBusy(false);
    }
  };
  const bottomTools = variant === "docked";
  const commands = {
    bold: "bold", italic: "italic", strike: "strike", numbers: "orderedList",
    bullets: "bulletList", todo: "taskList",
  } as const;
  const labels = {
    bold: "加粗", italic: "斜体", strike: "删除线", numbers: "有序列表", bullets: "无序列表",
    todo: "待办", image: "添加图片", undo: "撤销", redo: "重做",
  };
  type Tool = keyof typeof labels;
  const runTool = async (name: Tool) => {
    if (!editor || editor.isDestroyed || !editor.isEditable) return;
    try {
      if (name === "image") {
        const image = await importImage();
        if (image && !editor.isDestroyed && editor.isEditable)
          editor.chain().focus().insertContent({type: "image", attrs: {assetId: image.id, src: image.src}}).run();
      } else if (name === "undo" || name === "redo") {
        editor.chain().focus()[name]().run();
      } else {
        executeToolbarCommand(editor, {
          action: commands[name], documentId: editingDocument?.id ?? draftKey,
          sessionId: "desktop", revision: editBase.current?.revision ?? 0,
        }, new Map());
      }
    } catch (error) { notify(String(error)); }
  };
  const disabled = (name: Tool) => (name === "undo" || name === "redo") && !history?.[name];
  const menu = (names: Tool[]) => ({
    items: names.map(name => ({
      key: name, label: labels[name], icon: <Icon name={name} size={16}/>,
      disabled: disabled(name), onClick: () => void runTool(name),
    })),
  });
  const tool = (name: Tool) => (
    <Action key={name} className="tool-button" label={labels[name]} title={labels[name]}
      disabled={disabled(name)} onClick={() => void runTool(name)}>
      <Icon name={name} size={18}/>
    </Action>
  );
  const toolbar = (
    <div className="editor-chrome">
      <div className="editor-toolbar" role="toolbar" aria-label="小记编辑工具" onMouseDownCapture={keepToolbarSelection}>
        {bottomTools ? <>
          <Dropdown menu={menu(["bold", "italic", "strike", "undo", "redo"])}>
            <Action className="tool-button memo-format" label="文字格式" title="文字格式">Aa</Action>
          </Dropdown>
          {tool("todo")}{tool("image")}
        </> : <>
          <div className="tool-group">{(Object.keys(commands) as Tool[]).map(tool)}</div>
          <div className="tool-group">{tool("image")}</div>
          {tool("undo")}{tool("redo")}
        </>}
      </div>
    </div>
  );
  return (
    <div
      className={`memo-paper-composer ${variant === "document" ? "memo-document-composer" : ""}`}
      inert={busy}
      onKeyDownCapture={(e) => {
        const target = e.target as HTMLElement
        if (!e.currentTarget.contains(target) || !target.closest(".tiptap, .compose-title")) return
        editorShortcut(e.nativeEvent,
          () => void flush.current().then(() => notify("草稿已保存"), error => notify(String(error))),
          () => void publish())
      }}
    >
      {!bottomTools && toolbar}
      <div className="compose-editor memo-paper-input production-editor"
        onMouseDown={event => {
          if (event.button !== 0 || !editor || !editor.isEditable) return;
          // Preserve native caret placement/selection inside the editor itself.
          if (editor.view.dom.contains(event.target as Node)) return;
          event.preventDefault();
          editor.commands.focus("end");
        }}>

        <EditorContent editor={editor} />
      </div>
      {!!tags.length && (
        <MemoTags className="composer-selected-tags" tags={tags} onChange={next=>{
          setTags(next);
          tagRef.current=next;
          schedule();
        }}/>
      )}
      <footer className="memo-composer-footer">
        {bottomTools && <Dropdown menu={menu(["numbers", "bullets", "todo", "image"])}>
          <Action className="memo-insert" label="插入内容" title="插入内容"><Icon name="plus" size={18}/></Action>
        </Dropdown>}
        <MemoTagEditor
          showTags={false}
          allTags={allTags}
          open={tagsOpen}
          tags={tags}
          onChange={(value) => {
            setTags(value);
            tagRef.current = value;
            schedule();
          }}
        />
        {bottomTools && toolbar}
        <div className="memo-publish">
          <span>
            {preferences.showWordCount && (!bottomTools || words) ? `${words ?? 0} 字 · ` : ""}{shortcutLabel("⌘ Enter")}
          </span>
          {editingDocument && <Action disabled={busy} onClick={cancel}>取消</Action>}
          <Action
            className="publish-button"
            disabled={busy || !hasContent}
            onClick={() => void publish()}
          >
            {editingDocument ? "更新" : "发布"}
          </Action>
        </div>
      </footer>
    </div>
  );
}
