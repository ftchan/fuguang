export { tabSwipeDirection } from '@yumo/core/domain/tabSwipe.ts';
const tabs = ['/', '/memos', '/ai', '/profile'] as const;
export function nextTabPath(path: string, direction: number) {
  const index = tabs.findIndex((tab) => tab === path);
  if (index < 0 || direction === 0) return undefined;
  return tabs[index + direction];
}

// At either end the same gesture continues to the adjacent main tab.
export function nextMemoSection(index: number, direction: number) {
  'worklet';
  const next = index + direction;
  return direction !== 0 && next >= 0 && next <= 2 ? next : undefined;
}

// Positive motion reveals the next page. A direction reversal may switch
// between the inner and outer pager, but one drag can travel only one page.
export function dragPosition(tab: number, section: number, dx: number, width: number) {
  'worklet';
  const progress = Math.max(-1, Math.min(1, -dx / Math.max(width, 1)));
  if (tab === 1 && nextMemoSection(section, Math.sign(progress)) !== undefined) {
    return { tab, section: section + progress };
  }
  return { tab: Math.max(0, Math.min(3, tab + progress)), section };
}

export function releaseDirection(dx: number, dy: number, vx: number, width: number) {
  'worklet';
  if (Math.abs(dx) < 12 || Math.abs(dx) <= Math.abs(dy) * 1.5) return 0;
  const distance = -dx / Math.max(width, 1);
  const velocity = -vx / Math.max(width, 1);
  if (distance * velocity < 0 && Math.abs(vx) > 400) return 0;
  if (Math.abs(distance) < 0.24 && Math.abs(vx) < 550) return 0;
  return distance > 0 ? 1 : -1;
}

export function underlineFrame(frames: { x: number; width: number }[], position: number) {
  'worklet';
  const p = Math.max(0, Math.min(2, position));
  const i = Math.floor(p), a = frames[i], b = frames[i + 1] ?? a;
  if (!a) return { x: 0, width: 0 };
  return {
    x: a.x + 2 + (b.x - a.x) * (p - i),
    width: Math.max(0, a.width - 4 + (b.width - a.width) * (p - i)),
  };
}

// Pick up a settling page at its current offset instead of snapping to the
// previous destination. A full drag still reaches exactly one neighbour.
export function continueDrag(
  tab: number, section: number, dx: number, width: number,
  start: { tab: number; section: number },
) {
  'worklet';
  const next = dragPosition(tab, section, dx, width);
  const remaining = Math.max(0, 1 - Math.abs(dx) / Math.max(1, width));
  return {
    tab: next.tab + (start.tab - tab) * remaining,
    section: next.section + (start.section - section) * remaining,
  };
}
