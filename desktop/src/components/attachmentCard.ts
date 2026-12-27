// Derived only for display. Imported details and attachment references stay intact.
export function attachmentDetail(label: string, size: unknown) {
  const extension = /\.([a-z0-9]{1,16})$/i.exec(label.trim())?.[1].toUpperCase()
  const type = extension === "LAKEBOOK" ? "Lakebook" : extension || "文件"
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) return type
  const unit = size < 1024 ? 0 : size < 1024 ** 2 ? 1 : 2
  const amount = Number((size / 1024 ** unit).toFixed(1))
  return `${type} · ${amount} ${["B", "KB", "MB"][unit]}`
}
