const sessions = new Set<symbol>();
const listeners = new Set<() => void>();
export function onEditingEnded(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function beginEditing() { const id = Symbol(); sessions.add(id); return () => { sessions.delete(id); if (!sessions.size) listeners.forEach(listener => listener()); }; }
export function isEditing() { return sessions.size > 0; }
