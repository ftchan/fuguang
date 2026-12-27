import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import type { StackCardStyleInterpolator } from 'expo-router/js-stack';
// Android timing uses a 60 Hz lookup table. Native springs integrate the actual
// vsync interval. Critical damping keeps the slide monotonic at any refresh rate.
export function slideSpring(distance: 'progress' | 'pixels', speed = 28) {
  return {
    stiffness: speed * speed,
    damping: 2 * speed,
    mass: 1,
    overshootClamping: true,
    restDisplacementThreshold: distance === 'progress' ? 0.001 : 0.4,
    restSpeedThreshold: distance === 'progress' ? 0.04 : 16,
  };
}

// A critically damped spring covers 99.9% of a unit step in ~9.23 time constants.
// Duration is a settling-time target, not a fixed number of frames.
export function animateTo(
  value: Animated.Value,
  toValue: number,
  duration: number,
  unit: 'progress' | 'pixels' = 'progress',
) {
  if (duration <= 0) return Animated.timing(value, { toValue, duration: 0, useNativeDriver: true });
  return Animated.spring(value, {
    toValue,
    ...slideSpring(unit, 9230 / duration),
    useNativeDriver: true,
  });
}

export const stackSlide = { animation: 'spring', config: slideSpring('pixels') } as const;
export function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (active) setReduced(value);
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => {
      active = false;
      sub.remove();
    };
  }, []);
  return reduced;
}
export const pageInterpolator: StackCardStyleInterpolator = ({ current, next, layouts: { screen }, inverted }) => ({
  cardStyle: {
    transform: [
      {
        translateX: Animated.multiply(
          Animated.add(
            current.progress.interpolate({ inputRange: [0, 1], outputRange: [screen.width, 0], extrapolate: 'clamp' }),
            next
              ? next.progress.interpolate({
                  inputRange: [0, 1],
                  outputRange: [0, -screen.width * 0.28],
                  extrapolate: 'clamp',
                })
              : 0,
          ),
          inverted,
        ),
      },
    ],
  },
  overlayStyle: {
    backgroundColor: '#000',
    opacity: current.progress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.06], extrapolate: 'clamp' }),
  },
});
