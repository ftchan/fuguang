export type KeyboardFrame = { screenY: number; screenX: number; width: number; height: number };
// Use the measured viewport, so adjustResize and overlay keyboards share one calculation.
export function keyboardBottom(container: { bottom: number; width: number }, frame: KeyboardFrame | undefined, resting: number, gap: number) {
  if (!frame || frame.height < 80 || frame.width < container.width * .75) return resting;
  return Math.max(0, container.bottom - frame.screenY) + gap;
}

// Match the IME on every frame. The gap above the navigation bar gradually
// gives way to an 8 dp gap above the keyboard, on the same path in reverse.
export function memoKeyboardFrame(height: number, safeBottom: number) {
  'worklet';
  const keyboard = Math.max(0, height);
  const rest = safeBottom + 74;
  const progress = Math.min(1, keyboard / Math.max(220, rest * 2));
  return { progress, bottom: keyboard + rest + (8 - rest) * progress };
}
