import { animateTo } from './motion';
import { useEffect, useRef, type PropsWithChildren } from 'react';
import { AccessibilityInfo, Animated, type StyleProp, type ViewStyle } from 'react-native';

/** Figma rise-in, respecting reduced motion. */
export function RiseIn({ children, style, distance = 18, duration = 280, empty = false }: PropsWithChildren<{ style?: StyleProp<ViewStyle>; distance?: number; duration?: number; empty?: boolean }>) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    let active = true;
    let animation: Animated.CompositeAnimation | undefined;
    const finish = () => { animation?.stop(); progress.setValue(1); };
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active) return;
      if (reduced) { finish(); return; }
      animation = animateTo(progress, 1, duration);
      animation.start();
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', reduced => { if (reduced) finish(); });
    return () => { active = false; animation?.stop(); subscription.remove(); };
  }, [progress, duration, empty]);
  return <Animated.View style={[style, { opacity: progress, transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [distance, 0] }) }] }]}>{children}</Animated.View>;
}
