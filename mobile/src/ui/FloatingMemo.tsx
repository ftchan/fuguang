import { useEffect, useState, type ReactNode } from 'react';
import { Keyboard, View } from 'react-native';
import { scheduleOnRN } from 'react-native-worklets';
import Animated, { KeyboardState, useSharedValue, type SharedValue, useAnimatedKeyboard, useAnimatedReaction, useAnimatedStyle, useDerivedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { memoKeyboardFrame } from './keyboardGeometry';
import { useTheme } from './theme';

// Subscribe only while the inline editor is on screen. Sheets retain their own
// keyboard avoidance. No secondary timing animation to lag behind a reversal.
function KeyboardFollower({ value, onHidden }: { value: SharedValue<number>; onHidden(): void }) {
  const { height, state } = useAnimatedKeyboard();
  // Android can replay the last OPEN height after the screen lost focus
  // during an IME transition. Ignore it until a fresh transition or show event.
  const tracking = useSharedValue(Keyboard.isVisible());
  useAnimatedReaction(() => ({ phase: state.value, pixels: height.value }), ({ phase, pixels }, previous) => {
    if (phase === KeyboardState.CLOSED) {
      tracking.value = false;
      value.value = 0;
      if (previous?.phase === KeyboardState.CLOSING) scheduleOnRN(onHidden);
      return;
    }
    if (phase === KeyboardState.OPENING || (phase === KeyboardState.CLOSING && previous && pixels !== previous.pixels)) {
      tracking.value = true;
    }
    value.value = tracking.value ? pixels : 0;
  });
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => {
      tracking.value = true;
      value.value = height.value;
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => {
      tracking.value = false;
      value.value = 0;
    });
    return () => { show.remove(); hide.remove(); value.value = 0; };
  }, [height, tracking, value]);
  return null;
}

export function FloatingMemo({ input, send, tools, saving, active, listening, onHidden }: {
  input: ReactNode;
  send: ReactNode;
  tools: ReactNode;
  saving: boolean;
  active: boolean;
  listening: boolean;
  onHidden(): void;
}) {
  const c = useTheme();
  const { bottom } = useSafeAreaInsets();
  // Register the IME observer on the first touch, before the WebView gains
  // focus. Merely paging past the composer must not reconfigure Android insets.
  const [touched, setTouched] = useState(false);
  useEffect(() => { if (!listening) setTouched(false); }, [listening]);
  const height = useSharedValue(0);
  const [toolsHeight, setToolsHeight] = useState(48);
  const frame = useDerivedValue(() => memoKeyboardFrame(height.value, bottom));
  const position = useAnimatedStyle(() => ({
    transform: [{ translateY: -frame.value.bottom }],
  }));
  const inputSize = useAnimatedStyle(() => ({ height: 82 + 34 * frame.value.progress, marginRight: 52 * (1 - frame.value.progress) }));
  const reveal = useAnimatedStyle(() => ({
    height: toolsHeight * frame.value.progress,
    opacity: frame.value.progress,
  }));

  return (
    <Animated.View onTouchStart={() => setTouched(true)} style={[{
      position: 'absolute', bottom: 0, alignSelf: 'center', width: '90%', maxWidth: 646,
      overflow: 'hidden', backgroundColor: c.background, borderRadius: 18, borderWidth: 1,
      borderColor: c.line, boxShadow: c.dark ? '0px 4px 18px #00000055' : '0px 4px 18px #162a451a',
    }, position]}>
      {listening && (touched || active) && <KeyboardFollower value={height} onHidden={onHidden} />}
      <Animated.View pointerEvents={saving ? 'none' : 'auto'} style={inputSize}>
        {input}
      </Animated.View>
      <Animated.View style={[{ overflow: 'hidden' }, reveal]} accessibilityElementsHidden={!active}
        importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}>
        <View style={{ position: 'absolute', top: 0, left: 8, right: 8 }}
          onLayout={(event) => setToolsHeight(event.nativeEvent.layout.height)}>
          {tools}
        </View>
      </Animated.View>
      <View style={{ position: 'absolute', right: 8, bottom: 6 }}>{send}</View>
    </Animated.View>
  );
}
