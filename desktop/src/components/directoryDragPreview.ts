/** Render only the row's visual content, never a pressed/focused button clone. */
export function createDirectoryDragPreview(row: HTMLElement, title: string) {
  const doc = row.ownerDocument
  const preview = doc.createElement('div')
  preview.className = 'directory-drag-ghost'
  preview.setAttribute('aria-hidden', 'true')
  const icon = row.querySelector('.tree-leading .design-icon')?.cloneNode(true) as HTMLElement | undefined
  if (icon) {
    if (row.querySelector('.tree-leading.open')) icon.style.transform = 'rotate(90deg)'
    preview.append(icon)
  }
  const label = doc.createElement('span')
  label.className = 'directory-drag-label'
  label.textContent = title
  preview.append(label)
  return preview
}
