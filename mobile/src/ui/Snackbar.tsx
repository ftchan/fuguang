import { Text } from './Typography';
import { Pressable } from 'react-native';
import { FeedbackBubble } from './FeedbackBubble';
import { useTheme } from './theme';

export function Snackbar({ message, busy, onUndo, onDismiss }: { message: string; busy: boolean; onUndo?(): void; onDismiss(): void }) {
  const c = useTheme();
  return <FeedbackBubble interactive={!!onUndo} duration={busy ? undefined : onUndo ? 6000 : 2400} onDismiss={onDismiss}>
    <Text accessibilityLiveRegion="polite" style={{ flexShrink: 1, color: c.text, fontSize: 13, lineHeight: 19 }}>{message}</Text>
    {onUndo && <Pressable accessibilityRole="button" accessibilityLabel="撤销删除" disabled={busy} onPress={onUndo} hitSlop={6} style={{ minHeight: 36, paddingHorizontal: 8, justifyContent: 'center', borderRadius: 8, opacity: busy ? .4 : 1 }}><Text style={{ color: c.accent, fontSize: 13, fontWeight: '600' }}>{busy ? '恢复中' : '撤销'}</Text></Pressable>}
  </FeedbackBubble>;
}
