const tabs = ['/', '/memos', '/search', '/profile'] as const;
export function tabSwipeDirection(dx: number, dy: number, velocityX = 0): -1 | 0 | 1 {
  const horizontal = Math.abs(dx) > Math.abs(dy) * 1.5;
  const committed = Math.abs(dx) >= 36 || (Math.abs(dx) >= 18 && Math.abs(velocityX) >= 450 && Math.sign(dx) === Math.sign(velocityX));
  return horizontal && committed ? (dx < 0 ? 1 : -1) : 0;
}
export function nextTabPath(path: string, direction: number) {
  const index = tabs.findIndex(tab => tab === path);
  if (index < 0 || direction === 0) return undefined;
  return tabs[index + direction];
}
