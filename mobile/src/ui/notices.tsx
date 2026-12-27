import { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { create } from 'zustand';
import { Snackbar } from './Snackbar';
import { message } from './components';
let sequence = 0;
type Notice = { key: number; message: string; undo?: () => Promise<void> };
export const useNotices = create<{ notice: Notice | null }>(() => ({ notice: null }));
export function notify(message: string, undo?: () => Promise<void>) { useNotices.setState({ notice: { key: ++sequence, message, undo } }); }
export function NoticeHost() {
  const notice = useNotices(s => s.notice), [busy, setBusy] = useState(false), lock = useRef(false);
  const dismiss = useCallback(() => { if (!lock.current) useNotices.setState({ notice: null }); }, []);
  if (!notice) return null;
  const undo = async () => {
    if (lock.current || !notice.undo) return;
    lock.current = true; setBusy(true);
    try { await notice.undo(); if (useNotices.getState().notice?.key === notice.key) useNotices.setState({ notice: null }); }
    catch (error) { message(error); }
    finally { lock.current = false; setBusy(false); }
  };
  return <View pointerEvents="box-none" style={{ position: 'absolute', inset: 0 }}><Snackbar key={notice.key} message={notice.message} busy={busy} onUndo={notice.undo ? () => { void undo(); } : undefined} onDismiss={dismiss} /></View>;
}
