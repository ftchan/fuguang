import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, RefreshControl } from 'react-native';
import { usePathname } from 'expo-router';
import { syncFeedbackVisibility } from '../sync/feedbackVisibility';
import { syncSelected, useSyncRuntime } from '../sync/SyncService';
import { useRepository } from '../storage/hooks';
import { Text } from './Typography';
import { useTheme } from './theme';
import { FeedbackBubble } from './FeedbackBubble';
import { useNotices } from './notices';

export function usePullSync(refresh: () => void, enabled = true) {
  const repo = useRepository(), pathname = usePathname(), c = useTheme();
  const running = useSyncRuntime(s => syncFeedbackVisibility(s, pathname).refreshing);
  return <RefreshControl enabled={enabled} refreshing={running} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.sheet} onRefresh={() => {
    refresh();
    void syncSelected(repo, pathname).catch(() => {}); // Global host shows the service result.
  }} />;
}

export function SyncFeedbackHost() {
  const pathname = usePathname(), c = useTheme();
  const outcome = useSyncRuntime(s => s.outcome);
  const running = useSyncRuntime(s => s.running);
  const progress = useSyncRuntime(s => syncFeedbackVisibility(s, pathname).showProgress ? s.progress || '正在同步…' : null);
  const notice = useNotices(s => s.notice);
  const last = useRef(0);
  const [completion, setCompletion] = useState<{ id: number; message: string; failed: boolean } | null>(null);
  useEffect(() => {
    if (!outcome || outcome.id === last.current) return;
    last.current = outcome.id;
    setCompletion(outcome);
    const timer = setTimeout(() => setCompletion(null), outcome.failed ? 6000 : 4200);
    return () => clearTimeout(timer);
  }, [outcome]);
  useEffect(() => { if (running) setCompletion(null); }, [running]);
  const showProgress = progress !== null;
  if (notice || (!showProgress && !completion)) return null;
  return <FeedbackBubble key={showProgress ? 'progress' : completion!.id} duration={showProgress ? undefined : completion?.failed ? 5600 : 2400} onDismiss={() => setCompletion(null)}>
    {showProgress && <ActivityIndicator size="small" color={c.accent} />}
    <Text accessibilityLiveRegion="polite" style={{ flexShrink: 1, fontSize: 13, lineHeight: 19, color: completion?.failed && !showProgress ? c.danger : c.text }}>{progress ?? completion?.message}</Text>
  </FeedbackBubble>;
}
