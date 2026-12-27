import { useCallback, useEffect, useRef, useState, type ElementRef } from 'react';
import { AccessibilityInfo, Animated, Easing, Keyboard, Platform, View, type KeyboardEvent } from 'react-native';
import { keyboardBottom, type KeyboardFrame } from './keyboardGeometry';

/** Dock against the actual keyboard frame without counting an already resized window twice. */
export function useKeyboardDock(resting = 0, gap = 0, enabled = true, nativeTransform = false) {
  const ref = useRef<ElementRef<typeof View> | null>(null), bottom = useRef(new Animated.Value(resting)).current;
  const geometry = useRef<{ bottom: number; width: number } | undefined>(undefined);
  const frame = useRef<KeyboardFrame | undefined>(undefined), reduced = useRef(false), generation = useRef(0);
  const [settled, setSettled] = useState(false);
  const [inset, setInset] = useState(resting);
  const [visible, setVisible] = useState(false);
  const measure = useCallback((duration = 220) => {
    const ticket = ++generation.current;
    ref.current?.measureInWindow((_x, y, width, height) => {
      if (ticket !== generation.current || !height) return;
      const previous = geometry.current, next = { bottom: y + height, width };
      geometry.current = next;
      const target = keyboardBottom(next, frame.current, resting, gap);
      setInset(target);
      bottom.stopAnimation(value => {
        if (ticket !== generation.current) return;
        // Preserve screen position when Android resizes the viewport before the IME event.
        const adjusted = value + (previous ? next.bottom - previous.bottom : 0);
        bottom.setValue(adjusted);
        if (Math.abs(adjusted - target) < .5 || duration === 0) { bottom.setValue(target); setSettled(true); return; }
        setSettled(false);
        Animated.timing(bottom, { toValue: target, duration: reduced.current ? 0 : duration, easing: Easing.out(Easing.cubic), useNativeDriver: nativeTransform }).start(({ finished }) => { if (finished && ticket === generation.current) setSettled(true); });
      });
    });
  }, [resting, gap, bottom, nativeTransform]);
  useEffect(() => {
    if (!enabled) {
      generation.current++;
      geometry.current = undefined; frame.current = undefined;
      bottom.stopAnimation(); bottom.setValue(resting);
      setInset(resting); setVisible(false); setSettled(false);
      return;
    }
    geometry.current = undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { reduced.current = value; });
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reduced.current = value; });
    const update = (event: KeyboardEvent) => { frame.current = event.endCoordinates; setSettled(false); setVisible(true); measure(event.duration || 220); };
    const hide = (event: KeyboardEvent) => { frame.current = undefined; setVisible(false); measure(event.duration || 220); };
    const showSub = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow', update);
    const hideSub = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', hide);
    frame.current = Keyboard.metrics() ?? undefined; setVisible(Keyboard.isVisible()); measure(0);
    return () => { showSub.remove(); hideSub.remove(); motion.remove(); generation.current++; bottom.stopAnimation(); };
  }, [enabled, measure, bottom]);
  return { ref, bottom, inset, settled, visible, onLayout: () => { if (enabled) measure(geometry.current ? 220 : 0); } };
}
