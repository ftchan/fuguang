import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { all, common, createLowlight } from 'lowlight'
import { openCodeLanguageMenu, openCodeThemeMenu } from './CodeLanguageMenu'
import { resolveCodeTheme } from './editorCodeThemes'
import { closeHistory } from '@tiptap/pm/history'

const lowlight = createLowlight({ ...common, shell: common.bash, nginx: all.nginx })
// Markdown exporters use shell for shell scripts, not shell-session output.
lowlight.registerAlias({ bash: ['shell', 'sh', 'zsh'] })
const languages = [
  ['text', '纯文本'], ['auto', '自动识别'], ['javascript', 'JavaScript'], ['typescript', 'TypeScript'],
  ['xml', 'HTML / XML'], ['css', 'CSS'], ['json', 'JSON'], ['python', 'Python'], ['java', 'Java'],
  ['c', 'C'], ['cpp', 'C++'], ['csharp', 'C#'], ['go', 'Go'], ['rust', 'Rust'], ['swift', 'Swift'],
  ['kotlin', 'Kotlin'], ['bash', 'Shell'], ['sql', 'SQL'], ['yaml', 'YAML'], ['markdown', 'Markdown'],
  ['nginx', 'Nginx'], ['shell', 'Shell'], ['ruby', 'Ruby'], ['php', 'PHP'], ['diff', 'Diff'],
] as const

export const EditorCodeBlock = CodeBlockLowlight.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      codeName: { default: '', parseHTML: element => element.getAttribute('data-code-name') || '', renderHTML: attrs => attrs.codeName ? { 'data-code-name': attrs.codeName } : {} },
      codeTheme: { default: 'github-light', parseHTML: element => element.getAttribute('data-code-theme') || 'github-light', renderHTML: attrs => ({ 'data-code-theme': attrs.codeTheme }) },
    }
  },
  addNodeView() {
    return ({ node, editor, view, getPos }) => {
      let current = node
      const doc = view.dom.ownerDocument
      const dom = doc.createElement('div'); dom.className = 'editor-code-block'
      const header = doc.createElement('div'); header.className = 'editor-code-header'; header.contentEditable = 'false'
      const name = doc.createElement('input'); name.className = 'editor-code-name'; name.setAttribute('aria-label', '代码块名称'); name.maxLength = 120
      const language = doc.createElement('button'); language.type = 'button'; language.className = 'editor-code-language'; language.setAttribute('aria-label', '代码语言'); language.setAttribute('aria-haspopup', 'menu'); language.setAttribute('aria-expanded', 'false')
      const languageLabel = doc.createElement('span'); languageLabel.className = 'editor-code-language-label'
      const arrow = doc.createElement('span'); arrow.className = 'editor-code-language-arrow'; arrow.setAttribute('aria-hidden', 'true'); language.append(languageLabel, arrow)
      let closeLanguageMenu: (() => void) | undefined
      const theme = doc.createElement('button'); theme.type = 'button'; theme.className = 'editor-code-language editor-code-theme'; theme.setAttribute('aria-label', '代码块主题'); theme.setAttribute('aria-haspopup', 'menu'); theme.setAttribute('aria-expanded', 'false')
      const themeLabel = doc.createElement('span'); themeLabel.className = 'editor-code-language-label'
      const themeArrow = arrow.cloneNode(true); theme.append(themeLabel, themeArrow)
      let closeThemeMenu: (() => void) | undefined
      const pre = doc.createElement('pre'), code = doc.createElement('code'); pre.append(code)
      const gutter = doc.createElement('span'), fold = doc.createElement('button')
      gutter.contentEditable = 'false'
      gutter.className = 'code-gutter'
      gutter.setAttribute('aria-hidden','true')
      pre.prepend(gutter)
      fold.type = 'button'
      fold.onclick = () => {
        if (editor.isEditable) change({foldCode: !current.attrs.foldCode})
        else {pre.hidden = !pre.hidden; fold.textContent = pre.hidden ? '展开' : '折叠'}
      }
      header.append(name, language, theme, fold); dom.append(header, pre)
      const change = (attrs: Record<string, string | boolean | null>, separate = true) => {
        if (!editor.isEditable || editor.view.composing) return
        const pos = getPos()
        if (typeof pos !== 'number' || editor.state.doc.nodeAt(pos)?.type !== current.type) return
        const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...current.attrs, ...attrs })
        editor.view.dispatch(separate ? closeHistory(tr) : tr)
        if (separate) editor.view.dispatch(closeHistory(editor.state.tr))
      }
      language.addEventListener('click', () => {
        if (!editor.isEditable || view.composing) return
        if (closeLanguageMenu) { closeLanguageMenu(); return }
        const selected = current.attrs.language || 'auto'
        const options: readonly (readonly [string, string])[] = languages.some(([id]) => id === selected) ? languages : [...languages, [selected, selected]]
        language.setAttribute('aria-expanded', 'true')
        closeLanguageMenu = openCodeLanguageMenu(language, options, selected, value => change({ language: value === 'auto' ? null : value }), () => { closeLanguageMenu = undefined; language.setAttribute('aria-expanded', 'false') })
      })
      theme.addEventListener('click', () => {
        if (!editor.isEditable || view.composing) return
        if (closeThemeMenu) { closeThemeMenu(); return }
        theme.setAttribute('aria-expanded', 'true')
        closeThemeMenu = openCodeThemeMenu(theme, resolveCodeTheme(current.attrs.codeTheme).id, value => change({ codeTheme: value }), () => { closeThemeMenu = undefined; theme.setAttribute('aria-expanded', 'false') })
      })
      name.addEventListener('focus', () => editor.view.dispatch(closeHistory(editor.state.tr)))
      name.addEventListener('input', () => change({ codeName: name.value }, false))
      name.addEventListener('blur', () => editor.view.dispatch(closeHistory(editor.state.tr)))
      name.addEventListener('keydown', event => { if (!event.isComposing && event.keyCode !== 229 && (event.key === 'Enter' || event.key === 'Escape')) { event.preventDefault(); editor.view.focus() } })
      const sync = () => {
        pre.hidden = !!current.attrs.foldCode
        fold.textContent = pre.hidden ? '展开' : '折叠'
        code.style.whiteSpace = current.attrs.wrapCode ? 'pre-wrap' : 'pre'
        gutter.hidden = !current.attrs.lineNumbers
        const count = gutter.hidden ? 0 : current.textContent.split('\n').length
        if (gutter.dataset.count !== String(count)) {
          gutter.dataset.count = String(count)
          gutter.textContent = Array.from({length:count},(_,i)=>i+1).join('\n')
        }
        const selected = current.attrs.language || 'auto'
        language.dataset.value = selected
        languageLabel.textContent = languages.find(([id]) => id === selected)?.[1] || selected
        language.title = languageLabel.textContent
        const selectedTheme = resolveCodeTheme(current.attrs.codeTheme)
        theme.dataset.value = selectedTheme.id
        dom.dataset.codeMode = selectedTheme.mode
        themeLabel.textContent = selectedTheme.name
        theme.title = selectedTheme.name
        dom.dataset.codeTheme = selectedTheme.id; dom.dataset.id = current.attrs.id || ''
        code.className = current.attrs.language ? `language-${current.attrs.language}` : ''
        if (doc.activeElement !== name) name.value = current.attrs.codeName || ''
        name.placeholder = editor.options.editable ? '代码块名称' : '未命名代码块'
        name.readOnly = !editor.options.editable; language.disabled = theme.disabled = !editor.options.editable
      }
      sync()
      return {
        dom, contentDOM: code,
        destroy() { closeLanguageMenu?.(); closeThemeMenu?.() },
        update(next) { if (next.type !== current.type) return false; current = next; sync(); return true },
        stopEvent: event => header.contains(event.target as Node),
        ignoreMutation: record => gutter.contains(record.target) || header.contains(record.target) || record.type === 'selection' && header.contains(doc.activeElement)
          || record.type === 'attributes' && [dom, pre, code].includes(record.target as HTMLElement),
      }
    }
  },
}).configure({ lowlight, defaultLanguage: null, enableTabIndentation: true, tabSize: 2 })
