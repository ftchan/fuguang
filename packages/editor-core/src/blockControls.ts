import { Extension } from '@tiptap/core';
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state';
import { blockAtPosition, blockNames, blockTransaction, executeBlockCommand, locateBlock, type BlockAction } from './blockCommands';
import { blockDrag } from './blockDrag';

/** Desktop block controls leave native text selection untouched. */
export const BlockControls = Extension.create({
  name: 'blockControls',
  addOptions() { return { followSelection: false, getToolbarBottom: null as ((dom: HTMLElement) => number) | null, onMessage: null as ((text: string) => void) | null }; },
  addProseMirrorPlugins() {
    const { getToolbarBottom } = this.options;
    const editor = this.editor, followSelection = this.options.followSelection, onMessage = this.options.onMessage;
    return [new Plugin({
      key: new PluginKey('blockControls'),
      view(view) {
        const doc = view.dom.ownerDocument, win = doc.defaultView!;
        const root = doc.createElement('div'); root.className = 'yumo-block-controls';
        const handle = doc.createElement('button'); handle.type = 'button'; handle.className = 'yumo-block-handle';
        handle.textContent = '⋮⋮'; handle.setAttribute('aria-label', '内容块操作'); handle.setAttribute('aria-haspopup', 'menu');
        handle.title = '内容块操作 · Alt+Shift+B';
        const menu = doc.createElement('div'); menu.className = 'yumo-block-menu'; menu.setAttribute('role', 'menu'); menu.setAttribute('aria-label', '内容块操作'); menu.hidden = true;
        const status = doc.createElement('div'); status.className = 'yumo-block-status'; status.setAttribute('role', 'status'); status.hidden = true;
        root.append(handle, menu, status); doc.body.append(root);
        view.dom.classList.add('yumo-block-editor');
        let targetId = '', open = false, hover = false, frame = 0, statusTimer = 0, hoverTimer = 0;
        const listeners: (() => void)[] = [];
        const listen = (node: EventTarget, name: string, fn: EventListener, capture = false) => { node.addEventListener(name, fn, capture); listeners.push(() => node.removeEventListener(name, fn, capture)); };
        const blocked = () => !editor.isEditable || !!view.dom.closest('[inert]');
        const selectionTarget = () => blockAtPosition(view.state, followSelection && !(view.state.selection instanceof NodeSelection) ? view.state.selection.head : view.state.selection.from);
        const message = (text: string) => {
          if (onMessage) { onMessage(text); return; }
          status.textContent = text; status.hidden = false; win.clearTimeout(statusTimer); statusTimer = win.setTimeout(() => { status.hidden = true; }, 3500);
        };
        const close = (focus = false) => { open = false; menu.hidden = true; handle.setAttribute('aria-expanded', 'false'); if (focus) view.focus(); };
        const targetFromElement = (element: Element | null) => {
          if (!element || !view.dom.contains(element)) return null;
          const identified = element.closest('[data-id]');
          const direct = identified?.getAttribute('data-id');
          const found = direct ? locateBlock(view.state, direct) : null;
          // Resolve inside the node so table/list ancestors are taken into account.
          if (found) return blockAtPosition(view.state, found.pos + (found.node.isLeaf ? 0 : 1));
          try { return blockAtPosition(view.state, view.posAtDOM(element, 0)); } catch { return null; }
        };
        const bounds = () => {
          const viewport = win.visualViewport;
          const top = viewport?.offsetTop ?? 0, left = viewport?.offsetLeft ?? 0;
          const inset = parseFloat(doc.body.style.getPropertyValue('--occluded-bottom')) || 0;
          return { top: top + 8, viewportLeft: left, left: left + 8, right: left + (viewport?.width ?? win.innerWidth) - 8,
            bottom: Math.min(top + (viewport?.height ?? win.innerHeight), win.innerHeight - inset) - 8 };
        };
        const position = () => {
          frame = 0;
          if (blocked()) { root.hidden = true; close(); return; }
          if (!open && !drag.pending() && (followSelection || !hover)) targetId = selectionTarget()?.id ?? '';
          const target = locateBlock(view.state, targetId);
          const nodeDOM = target && view.nodeDOM(target.pos);
          if (!target || !(nodeDOM instanceof win.HTMLElement)) { root.hidden = true; close(); return; }
          const rect = nodeDOM.getBoundingClientRect(), limit = bounds();
          const active = view.hasFocus() || root.contains(doc.activeElement) || hover || open || drag.pending();
          root.hidden = !drag.active() && (!active || rect.bottom < limit.top || rect.top > limit.bottom);
          if (root.hidden) { close(); return; }
          const touch = win.matchMedia('(pointer: coarse)').matches;
          const edge = view.dom.getBoundingClientRect();
          const hasEdgeBounds = edge.width > 0 && edge.height > 0;
          const contentTop = hasEdgeBounds ? Math.max(limit.top, edge.top) : limit.top;
          const contentBottom = hasEdgeBounds ? Math.min(limit.bottom, edge.bottom) : limit.bottom;
          // A list item's box starts at its text. Its outside marker sits to the
          // left of that box, so anchor the handle outside the containing list.
          const list = nodeDOM.matches('li') && nodeDOM.parentElement?.matches('ul,ol') ? nodeDOM.parentElement : null;
          // Keep the current paragraph as the command target, but clear all
          // enclosing callouts and quotes, including nested ones.
          let left = Math.min(rect.left, list?.getBoundingClientRect().left ?? rect.left);
          let callout = false;
          for (let parent: HTMLElement | null = nodeDOM; parent && parent !== view.dom; parent = parent.parentElement) {
            if (!parent.matches('blockquote,[data-callout]')) continue;
            left = Math.min(left, parent.getBoundingClientRect().left);
            if (parent.hasAttribute('data-callout')) callout = true;
          }
          const outside = callout && !touch && followSelection;
          handle.toggleAttribute('data-callout-handle', outside);
          const width = touch ? 44 : outside ? handle.offsetWidth || 26 : 26;
          const x = touch ? edge.right - 48 : left - width - 4;
          handle.style.left = `${Math.max(outside ? limit.viewportLeft : limit.left, Math.min(x, limit.right - width))}px`;
          const top = Math.max(contentTop, Math.min(rect.top + Math.min(rect.height, parseFloat(win.getComputedStyle(nodeDOM).lineHeight) || rect.height) / 2 - (touch ? 22 : 14), contentBottom - (touch ? 44 : 28)));
          // The fixed handle lives outside the editor's scroll container.
          const toolbarBottom = getToolbarBottom?.(view.dom);
          const covered = toolbarBottom !== undefined && top < toolbarBottom;
          // Keep pointer capture while dragging the source past the toolbar.
          handle.style.visibility = covered ? 'hidden' : '';
          if (covered && !drag.pending()) {
            root.hidden = true;
            close();
            return;
          }
          handle.style.top = `${top}px`;
          handle.setAttribute('aria-label', `${blockNames[target.node.type.name] ?? '内容块'}操作`);
          if (open) {
            menu.style.maxHeight = `${Math.max(80, limit.bottom - limit.top)}px`;
            const anchor = handle.getBoundingClientRect();
            menu.style.left = `${Math.max(limit.left, Math.min(anchor.left, limit.right - menu.offsetWidth))}px`;
            menu.style.top = `${Math.max(limit.top, Math.min(anchor.bottom + 4, limit.bottom - menu.offsetHeight))}px`;
          }
        };
        const schedule = () => { if (!frame) frame = win.requestAnimationFrame(position); };
        const run = (action: BlockAction, value?: string) => {
          try { executeBlockCommand(editor, action, targetId, value); close(); hover = false; schedule(); return true; }
          catch (error) { message(error instanceof Error ? error.message : String(error)); return false; }
        };
        const show = () => {
          if (blocked() || view.composing) { if (view.composing) message('请先确认当前输入的候选词'); return; }
          const target = locateBlock(view.state, targetId);
          if (!target) return;
          menu.replaceChildren();
          const heading = doc.createElement('div'); heading.className = 'yumo-block-menu-title'; heading.textContent = blockNames[target.node.type.name] ?? '内容块'; menu.append(heading);
          const addButton = (label: string, action: () => void, disabled = false, danger = false) => {
            const button = doc.createElement('button'); button.type = 'button'; button.textContent = label; button.setAttribute('role', 'menuitem'); button.disabled = disabled;
            if (danger) button.className = 'danger'; button.onclick = action; menu.append(button);
          };
          const $pos = view.state.doc.resolve(target.pos);
          for (let depth = $pos.depth; depth > 0; depth--) {
            const parent = $pos.node(depth), id = parent.attrs.id;
            if (typeof id === 'string' && locateBlock(view.state, id)) {
              addButton(`选择整个${blockNames[parent.type.name] ?? '上级块'}`, () => { targetId = id; show(); }); break;
            }
          }
          addButton('复制应用内块链接', () => { view.dom.dispatchEvent(new CustomEvent('yumo-copy-block', { detail: targetId })); close(true); }, !view.dom.dataset.documentId);
          const choices: [string, BlockAction, string?][] = [
            ['在上方插入', 'blockInsertBefore'], ['在下方插入', 'blockInsertAfter'],
            ['创建副本', 'blockDuplicate'], ['上移', 'blockMoveUp'], ['下移', 'blockMoveDown'],
          ];
          if (['paragraph', 'heading', 'codeBlock'].includes(target.node.type.name)) choices.push(
            ['转为正文', 'blockConvert', 'paragraph'], ['转为一级标题', 'blockConvert', 'h1'],
            ['转为二级标题', 'blockConvert', 'h2'], ['转为代码块', 'blockConvert', 'codeBlock']);
          choices.push(['删除此块', 'blockDelete']);
          choices.forEach(([label, action, value]) => addButton(label, () => run(action, value), !blockTransaction(view.state, action, targetId, value), action === 'blockDelete'));
          open = true; menu.hidden = false; handle.setAttribute('aria-expanded', 'true'); position();
          menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
        };
        const drag = blockDrag(view, handle, listen, {
          target: () => targetId, blocked, start: () => close(), refresh: schedule,
          move: (source, destination) => { targetId = source; return run('blockMove', destination); },
        });
        handle.onclick = event => { if (!drag.skipClick(event)) open ? close(true) : show(); };
        listen(view.dom, 'pointermove', (event: Event) => {
          if (followSelection || open || drag.pending() || (event as PointerEvent).pointerType === 'touch') return;
          const target = targetFromElement(event.target instanceof Element ? event.target : null);
          if (target) { targetId = target.id; hover = true; schedule(); }
        });
        listen(view.dom, 'pointerleave', () => { win.clearTimeout(hoverTimer); hoverTimer = win.setTimeout(() => { hover = false; schedule(); }, 120); });
        listen(handle, 'pointerenter', () => { win.clearTimeout(hoverTimer); hover = true; });
        listen(handle, 'pointerleave', () => { hover = false; schedule(); });
        listen(view.dom, 'focus', schedule); listen(view.dom, 'blur', schedule);
        listen(doc, 'pointerdown', event => { if (!root.contains(event.target as Node)) close(); }, true);
        listen(doc, 'keydown', (raw: Event) => {
          const event = raw as KeyboardEvent;
          if (event.altKey && event.shiftKey && event.code === 'KeyB' && view.hasFocus()) { event.preventDefault(); targetId = selectionTarget()?.id ?? ''; show(); return; }
          if (!open || !root.contains(doc.activeElement)) return;
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return; }
          if (event.key === 'Tab') { close(); return; }
          if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            event.preventDefault(); const buttons = Array.from(menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
            const current = buttons.indexOf(doc.activeElement as HTMLButtonElement);
            const index = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (current + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
            buttons[index]?.focus();
          }
        }, true);
        const refresh = () => { schedule(); drag.schedule(); };
        listen(doc, 'scroll', refresh, true); listen(win, 'resize', refresh);
        if (win.visualViewport) { listen(win.visualViewport, 'resize', refresh); listen(win.visualViewport, 'scroll', refresh); }
        listen(view.dom, 'yumo-block-copy-result', event => message(String((event as CustomEvent).detail)));
        position();
        return {
          update: () => { if (open && !locateBlock(view.state, targetId)) close(); refresh(); },
          destroy: () => { listeners.forEach(off => off()); drag.destroy(); win.cancelAnimationFrame(frame); win.clearTimeout(statusTimer); win.clearTimeout(hoverTimer); root.remove(); view.dom.classList.remove('yumo-block-editor'); },
        };
      },
    })];
  },
});
