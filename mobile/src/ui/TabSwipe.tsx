import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { Keyboard, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useMemoSelectionMode } from './memoSelection';
import { continueDrag, dragPosition, releaseDirection } from '../domain/tabSwipe';
import { useReducedMotion } from './motion';

const spring = { stiffness: 500, damping: 44, mass: 1, overshootClamping: true };
type Motion = {
  tab: SharedValue<number>;
  section: SharedValue<number>;
  selected: SharedValue<number>;
  settling: { current: { tab?: number; section?: number } };
  change: { current: ((index: number) => void) | null };
};
const SwipeContext = createContext<Motion | null>(null);
export function useMemoSectionSwipe(index: number, change: (index: number) => void) {
  const motion = useContext(SwipeContext)!;
  const reduced = useReducedMotion();
  useLayoutEffect(() => {
    motion.change.current = change;
    motion.selected.value = index;
    // A gesture has already started its spring on the UI thread. Only taps
    // and external navigation need a new animation.
    if (motion.settling.current.section !== index) {
      motion.section.value = reduced ? index : withSpring(index, spring);
    }
    motion.settling.current.section = undefined;
    return () => { motion.change.current = null; };
  }, [motion, index, change, reduced]);
  return motion.section;
}

export function SwipePage({ index, active, children, section = false }: PropsWithChildren<{
  index: number; active: boolean; section?: boolean;
}>) {
  const motion = useContext(SwipeContext)!;
  const position = section ? motion.section : motion.tab;
  const { width } = useWindowDimensions();
  const size = useSharedValue(width);
  const style = useAnimatedStyle(() => ({
    transform: [{ translateX: Math.max(-1, Math.min(1, index - position.value)) * size.value }],
  }));
  return (
    <Animated.View pointerEvents={active ? 'auto' : 'none'} accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      onLayout={(event) => { size.value = event.nativeEvent.layout.width; }}
      style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, style]}>
      {children}
    </Animated.View>
  );
}

export function TabSwipeFrame({ children, index, navigate }: PropsWithChildren<{
  index: number; navigate(index: number): void;
}>) {
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();
  const tab = useSharedValue(index), section = useSharedValue(0), selected = useSharedValue(0);
  const start = useSharedValue({ tab: index, section: 0 });
  const change = useRef<((index: number) => void) | null>(null);
  const settling = useRef<Motion['settling']['current']>({});
  const motion = useMemo(() => ({ tab, section, selected, change, settling }), [tab, section, selected]);
  const selecting = useMemoSelectionMode((s) => s.selecting);
  const [keyboard, setKeyboard] = useState(Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboard(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboard(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  useLayoutEffect(() => {
    if (settling.current.tab !== index) {
      tab.value = reduced || Math.abs(tab.value - index) > 1 ? index : withSpring(index, spring);
    }
    settling.current.tab = undefined;
  }, [index, reduced, tab]);

  const commit = useCallback((nextTab: number, nextSection: number) => {
    if (nextTab !== index) {
      settling.current.tab = nextTab;
      navigate(nextTab);
    } else if (change.current) {
      settling.current.section = nextSection;
      change.current(nextSection);
    }
  }, [index, navigate]);

  const pan = useMemo(() => Gesture.Pan()
    .enabled(!keyboard && !selecting)
    .activeOffsetX([-6, 6]).failOffsetY([-9, 9]).maxPointers(1)
    .onTouchesDown((event, manager) => {
      if (event.allTouches[0]?.absoluteY >= height - 100) manager.fail();
    })
    .onStart(() => {
      start.value = { tab: tab.value, section: section.value };
    })
    .onUpdate((event) => {
      if (reduced) return;
      const next = continueDrag(index, selected.value, event.translationX, width, start.value);
      tab.value = next.tab;
      section.value = next.section;
    })
    .onEnd((event, success) => {
      const direction = success ? releaseDirection(event.translationX, event.translationY, event.velocityX, width) : 0;
      const next = dragPosition(index, selected.value, -direction * width, width);
      const velocity = Math.max(-5, Math.min(5, -event.velocityX / width));
      if (next.tab !== tab.value) {
        tab.value = reduced ? next.tab : withSpring(next.tab, { ...spring, velocity: next.tab !== index ? velocity : 0 });
      }
      if (next.section !== section.value) {
        section.value = reduced ? next.section : withSpring(next.section, { ...spring, velocity: next.section !== selected.value ? velocity : 0 });
      }
      if (next.tab !== index || next.section !== selected.value) scheduleOnRN(commit, next.tab, next.section);
    }), [keyboard, selecting, height, width, index, reduced, selected, tab, section, start, commit]);
  return (
    <SwipeContext.Provider value={motion}>
      <GestureDetector gesture={pan}>
        <View collapsable={false} style={{ flex: 1, overflow: 'hidden' }}>{children}</View>
      </GestureDetector>
    </SwipeContext.Provider>
  );
}
