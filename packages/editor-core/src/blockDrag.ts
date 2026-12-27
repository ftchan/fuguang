import type { EditorView } from '@tiptap/pm/view';
import { blockTransaction, locateBlock, type BlockTarget } from './blockCommands';

type Point = { x: number; y: number };
type Listen = (node: EventTarget, name: string, fn: EventListener, capture?: boolean) => void;
const point = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });
const translate = ({ x, y }: Point) => `translate(${x}px, ${y}px)`;

export function blockDrag(view: EditorView, handle: HTMLButtonElement, listen: Listen, options: {
  target: () => string;
  blocked: () => boolean;
  start: () => void;
  move: (source: string, destination: string) => boolean;
  refresh: () => void;
}) {
  const doc = view.dom.ownerDocument, win = doc.defaultView!;
  let gesture: { id: number; mouse: boolean; source: string; origin: Point; cursor: Point } | null = null;
  let active: ReturnType<typeof lift> | null = null;
  let frame = 0, suppressClick = false;
  const animations = new Set<Animation>();
  const nodeElement = (pos: number) => {
    const element = view.nodeDOM(pos);
    return element instanceof win.HTMLElement ? element : null;
  };
  const stopAnimations = () => { animations.forEach(animation => animation.cancel()); animations.clear(); };

  function lift(source: BlockTarget, element: HTMLElement, origin: Point) {
    const rect = element.getBoundingClientRect();
    const layer = doc.createElement('div'); layer.className = 'yumo-block-drag-layer'; layer.inert = true;
    layer.setAttribute('aria-hidden', 'true');
    const line = doc.createElement('div'); line.className = 'yumo-block-insertion'; line.hidden = true;
    const preview = doc.createElement('div'); preview.className = 'yumo-block-preview production-editor';
    const content = doc.createElement('div'); content.className = 'tiptap ProseMirror yumo-block-preview-content';
    const { fontFamily, fontSize, lineHeight, color } = win.getComputedStyle(view.dom);
    Object.assign(content.style, { fontFamily, fontSize, lineHeight, color });
    const copy = element.cloneNode(true) as HTMLElement;
    copy.classList.add('yumo-block-preview-node');
    for (const node of [copy, ...copy.querySelectorAll('[id],[data-id]')]) {
      node.removeAttribute('id'); node.removeAttribute('data-id');
    }
    const list = element.parentElement;
    if (element.tagName === 'LI' && list?.matches('ul,ol')) {
      const wrapper = list.cloneNode(false) as HTMLElement;
      wrapper.removeAttribute('id'); wrapper.removeAttribute('data-id');
      wrapper.classList.add('yumo-block-preview-node');
      if (list instanceof win.HTMLOListElement && wrapper instanceof win.HTMLOListElement) {
        const start = list.hasAttribute('start') ? list.start : list.reversed ? list.children.length : 1;
        wrapper.start = start + Array.from(list.children).indexOf(element) * (list.reversed ? -1 : 1);
      }
      wrapper.append(copy); content.append(wrapper);
    } else content.append(copy);
    preview.style.width = `${rect.width}px`;
    preview.style.transform = translate({ x: rect.left, y: rect.top });
    preview.append(content); layer.append(line, preview); doc.body.append(layer);
    // Keep ProseMirror's observed content DOM untouched throughout the gesture.
    const dim = element.animate?.([{ opacity: .28 }, { opacity: .28 }], { duration: 1, fill: 'both' });
    handle.classList.add('yumo-block-handle-dragging');
    let scroll: HTMLElement | null = view.dom.parentElement;
    while (scroll && !/^(auto|scroll|overlay)$/.test(win.getComputedStyle(scroll).overflowY)) scroll = scroll.parentElement;
    scroll ??= doc.scrollingElement as HTMLElement | null;
    return { source, layer, line, preview, dim, scroll, offset: { x: rect.left - origin.x, y: rect.top - origin.y }, position: { x: rect.left, y: rect.top }, destination: '', document: view.state.doc };
  }

  function destinationAt(source: BlockTarget, cursor: Point) {
    const rect = view.dom.getBoundingClientRect();
    // The handle sits in the gutter, so a vertical drag may never enter the text column.
    if (cursor.x < rect.left - 32 || cursor.x > rect.right || cursor.y < rect.top || cursor.y > rect.bottom) return null;
    const left = Math.max(rect.left + 1, cursor.x);
    if (!view.dom.contains(doc.elementFromPoint(left, cursor.y))) return null;
    const hit = view.posAtCoords({ left, top: cursor.y });
    if (!hit) return null;
    for (const pos of [hit.inside, hit.pos]) {
      if (pos < 0) continue;
      const $hit = view.state.doc.resolve(pos);
      for (let depth = $hit.depth; depth >= 0; depth--) {
        if ($hit.node(depth) !== source.parent || $hit.start(depth) !== source.parentPos) continue;
        const index = Math.min($hit.index(depth), source.parent.childCount - 1);
        const id: unknown = source.parent.child(index).attrs.id;
        if (index !== source.index && typeof id === 'string') return { id, index, pos: $hit.posAtIndex(index, depth) };
        return null;
      }
    }
    return null;
  }

  function draw(autoScroll = false) {
    if (!gesture || !active) return;
    const { cursor } = gesture;
    const { source, offset, preview, line, scroll } = active;
    if (options.blocked() || view.composing || active.document !== view.state.doc) { finish(true); return; }
    active.position = { x: cursor.x + offset.x, y: cursor.y + offset.y };
    preview.style.transform = translate(active.position);
    if (autoScroll && scroll) {
      const rect = scroll === doc.scrollingElement ? { top: 0, bottom: win.innerHeight } : scroll.getBoundingClientRect();
      const editor = view.dom.getBoundingClientRect();
      const chrome = view.dom.closest('.compose-page')?.querySelector('.editor-chrome')?.getBoundingClientRect();
      const top = Math.max(0, rect.top, chrome?.bottom ?? 0), bottom = Math.min(win.innerHeight, rect.bottom);
      if (cursor.x >= editor.left - 32 && cursor.x <= editor.right && cursor.y >= rect.top && cursor.y <= bottom) {
        const step = cursor.y < top + 44 ? -12 : cursor.y > bottom - 44 ? 12 : 0;
        if (step) {
          const before = scroll.scrollTop;
          scroll.scrollTop += step;
          if (before !== scroll.scrollTop) schedule();
        }
      }
    }
    const hit = destinationAt(source, cursor);
    if (!hit || (hit.id !== active.destination && !blockTransaction(view.state, 'blockMove', source.id, hit.id))) {
      active.destination = ''; line.hidden = true; return;
    }
    const rect = nodeElement(hit.pos)?.getBoundingClientRect();
    if (!rect) { active.destination = ''; line.hidden = true; return; }
    active.destination = hit.id;
    line.style.width = `${rect.width}px`;
    line.style.transform = translate({ x: rect.left, y: hit.index < source.index ? rect.top - 2 : rect.bottom + 1 });
    line.hidden = false;
  }

  function schedule() {
    if (active && !frame) frame = win.requestAnimationFrame(() => { frame = 0; draw(true); });
  }

  function settle(sourceId: string, destinationId: string, from: Point) {
    const source = locateBlock(view.state, sourceId), destination = locateBlock(view.state, destinationId);
    if (!source || !destination) return;
    if (win.matchMedia('(prefers-reduced-motion: reduce)').matches) { options.move(sourceId, destinationId); return; }
    const before = new Map<string, Point>();
    const low = Math.min(source.index, destination.index), high = Math.max(source.index, destination.index);
    const oldEditorRect = view.dom.getBoundingClientRect();
    source.parent.forEach((node, offset, index) => {
      if (index < low || index > high || typeof node.attrs.id !== 'string') return;
      const rect = nodeElement(source.parentPos + offset)?.getBoundingClientRect();
      if (rect) before.set(node.attrs.id, { x: rect.left, y: rect.top });
    });
    if (!options.move(sourceId, destinationId)) return;
    const newEditorRect = view.dom.getBoundingClientRect();
    const moved = locateBlock(view.state, sourceId);
    moved?.parent.forEach((node, offset, index) => {
      if (index < low || index > high) return;
      const old = before.get(node.attrs.id);
      const element = old && nodeElement(moved.parentPos + offset);
      if (!old || !element || !element.animate) return;
      const rect = element.getBoundingClientRect();
      const delta = node.attrs.id === sourceId ? { x: from.x - rect.left, y: from.y - rect.top }
        : { x: old.x - rect.left + newEditorRect.left - oldEditorRect.left, y: old.y - rect.top + newEditorRect.top - oldEditorRect.top };
      if (Math.abs(delta.x) < .5 && Math.abs(delta.y) < .5) return;
      const animation = element.animate([{ transform: translate(delta) }, { transform: 'translate(0px, 0px)' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
      animations.add(animation);
      animation.onfinish = () => { animations.delete(animation); };
    });
  }

  function finish(cancel: boolean) {
    if (!gesture) return;
    const { id, source } = gesture, lifted = active;
    gesture = null; active = null;
    win.cancelAnimationFrame(frame); frame = 0;
    if (handle.hasPointerCapture?.(id)) handle.releasePointerCapture(id);
    if (lifted) {
      lifted.layer.remove(); lifted.dim?.cancel();
      handle.classList.remove('yumo-block-handle-dragging');
      if (!cancel && lifted.destination) settle(source, lifted.destination, lifted.position);
    }
    options.refresh();
  }

  listen(handle, 'pointerdown', raw => {
    const event = raw as PointerEvent;
    if (gesture || event.button !== 0 || !event.isPrimary || options.blocked() || view.composing) return;
    suppressClick = false;
    const source = options.target();
    if (!source) return;
    gesture = { id: event.pointerId, mouse: event.pointerType === 'mouse', source, origin: point(event), cursor: point(event) };
    handle.setPointerCapture?.(event.pointerId);
  });
  listen(handle, 'dragstart', event => event.preventDefault());
  function moveCursor(cursor: Point) {
    if (!gesture) return;
    gesture.cursor = cursor;
    if (!active) {
      if (Math.hypot(cursor.x - gesture.origin.x, cursor.y - gesture.origin.y) < 5) return;
      if (options.blocked() || view.composing) { finish(true); return; }
      const source = locateBlock(view.state, gesture.source);
      stopAnimations();
      const element = source && nodeElement(source.pos);
      if (!source || !element) { finish(true); return; }
      active = lift(source, element, gesture.origin);
      suppressClick = true;
      options.start();
    }
  }
  listen(doc, 'pointermove', raw => {
    const event = raw as PointerEvent;
    if (!gesture || event.pointerId !== gesture.id) return;
    moveCursor(point(event));
    if (active) { event.preventDefault(); schedule(); }
  }, true);
  // WKWebView can deliver mouse movement without a matching pointermove.
  listen(doc, 'mousemove', raw => {
    if (!gesture?.mouse) return;
    const cursor = point(raw as PointerEvent);
    if (cursor.x === gesture.cursor.x && cursor.y === gesture.cursor.y) return;
    moveCursor(cursor); schedule();
  }, true);
  listen(doc, 'pointerup', raw => {
    const event = raw as PointerEvent;
    if (!gesture || event.pointerId !== gesture.id) return;
    moveCursor(point(event));
    draw(); finish(false);
  }, true);
  const cancel = (raw: Event) => { if ((raw as PointerEvent).pointerId === gesture?.id) finish(true); };
  listen(doc, 'pointercancel', cancel, true);
  listen(handle, 'lostpointercapture', cancel);
  listen(win, 'blur', () => finish(true));
  listen(doc, 'keydown', raw => {
    if (gesture && (raw as KeyboardEvent).key === 'Escape') { raw.preventDefault(); raw.stopPropagation(); finish(true); }
  }, true);
  return {
    pending: () => !!gesture,
    active: () => !!active,
    skipClick: (event: MouseEvent) => {
      const skip = suppressClick && event.detail > 0;
      suppressClick = false;
      return skip;
    },
    schedule,
    destroy: () => { finish(true); stopAnimations(); },
  };
}
