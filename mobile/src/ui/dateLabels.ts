// Avoid locale-dependent ICU output on Android/Hermes.
export function dateLabel(timestamp: number) {
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}
export function relativeEditTime(timestamp: number, now = Date.now()) {
  const elapsed = Math.max(0, now - timestamp);
  if (elapsed < 60000) return '刚刚';
  if (elapsed < 3600000) return `${Math.floor(elapsed / 60000)} 分钟前`;
  if (elapsed < 86400000) return `${Math.floor(elapsed / 3600000)} 小时前`;
  const date = new Date(timestamp), today = new Date(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  if (date.getFullYear() === yesterday.getFullYear() && date.getMonth() === yesterday.getMonth() && date.getDate() === yesterday.getDate()) return '昨天';
  return `${date.getFullYear() === today.getFullYear() ? '' : `${date.getFullYear()}年`}${dateLabel(timestamp)}`;
}
export function relativeBrowseTime(timestamp: number, now = Date.now()) {
  const days = Math.floor(Math.max(0, now - timestamp) / 86400000);
  return days >= 2 && days < 30 ? `${days} 天前` : relativeEditTime(timestamp, now);
}
