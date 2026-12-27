/** Reading only: keep the DOM selectable, but let Chromium skip offscreen text layout/paint. */
export function optimizeReaderText(root: HTMLElement, fontSize: number, lineHeight: number, restoring: boolean) {
  if (!globalThis.CSS?.supports('content-visibility', 'auto') || !CSS.supports('contain-intrinsic-size', 'auto 100px')) return () => {};
  const paragraphs = Array.from(root.children).filter((node): node is HTMLElement => node instanceof HTMLElement && node.tagName === 'P' && !node.querySelector('img, video, iframe'));
  if (paragraphs.length < 80) return () => {};
  const style = getComputedStyle(root);
  const width = Math.max(1, root.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0));
  // Saved scroll positions depend on exact preceding heights: batch all reads before writes.
  const heights = restoring ? paragraphs.map(node => node.getBoundingClientRect().height) : paragraphs.map(node => {
    let units = 0;
    for (const char of node.textContent ?? '') units += char.charCodeAt(0) > 255 ? 1 : .55;
    const lines = Math.max(1, Math.ceil(units * fontSize / width)) + node.querySelectorAll('br').length;
    return Math.ceil(lines * fontSize * lineHeight);
  });
  paragraphs.forEach((node, index) => {
    node.style.setProperty('contain-intrinsic-size', `auto ${heights[index]}px`);
    node.style.setProperty('content-visibility', 'auto');
  });
  return () => paragraphs.forEach(node => {
    node.style.removeProperty('content-visibility');
    node.style.removeProperty('contain-intrinsic-size');
  });
}
