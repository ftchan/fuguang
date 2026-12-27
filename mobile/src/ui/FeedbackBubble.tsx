import { useEffect, useRef, type PropsWithChildren } from 'react';
import { Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { animateTo, useReducedMotion } from './motion';
import { useKeyboardDock } from './useKeyboardDock';
import { useTheme } from './theme';

// Only opacity/translation animate; no blur sampling or per-frame JS layout.
export function FeedbackBubble({ children, duration, onDismiss, interactive = false }: PropsWithChildren<{ duration?: number; onDismiss?(): void; interactive?: boolean }>) {
  const c = useTheme(), insets = useSafeAreaInsets(), reduced = useReducedMotion();
  // Clear the 60 dp tab bar and keep a 14 dp gap above it or the keyboard.
  const dock = useKeyboardDock(insets.bottom + 74, 14);
  const progress = useRef(new Animated.Value(0)).current;
  const dismiss = useRef(onDismiss); dismiss.current = onDismiss;
  useEffect(() => {
    const entrance = animateTo(progress, 1, reduced ? 0 : 180);
    const animation = duration === undefined ? entrance : Animated.sequence([
      entrance, Animated.delay(duration),
      animateTo(progress, 0, reduced ? 0 : 160),
    ]);
    animation.start(({ finished }) => { if (finished && duration !== undefined) dismiss.current?.(); });
    return () => animation.stop();
  }, [duration, reduced, progress]);
  return <View
    ref={dock.ref}
    onLayout={dock.onLayout}
    pointerEvents={interactive ? 'box-none' : 'none'}
    style={{
      position: 'absolute', inset: 0, zIndex: 100,
      justifyContent: 'flex-end', alignItems: 'center',
      paddingBottom: dock.inset,
      paddingLeft: Math.max(20, insets.left + 12),
      paddingRight: Math.max(20, insets.right + 12),
    }}
  >
    <Animated.View style={{ maxWidth: '100%', flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, borderWidth: 1, borderColor: c.mix('#e9e6de', '#ffffff14'), backgroundColor: c.mix('#fbfaf6', '#36373b'), boxShadow: c.dark ? '0px 3px 12px #00000026' : '0px 3px 12px #2f332b0d', opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [4, 0] }) }] }}>
      {children}
    </Animated.View>
  </View>;
}
