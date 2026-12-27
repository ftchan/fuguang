import { useState } from 'react';
import { Pressable, View, type LayoutRectangle } from 'react-native';
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated';
import { Text } from './Typography';
import { useTheme } from './theme';
import { underlineFrame } from '../domain/tabSwipe';

const labels = ['全部', '未完成待办', '已归档'];

export function MemoSections({ index, position, onChange }: {
  index: number; position: SharedValue<number>; onChange(index: number): void;
}) {
  const c = useTheme();
  const [frames, setFrames] = useState<LayoutRectangle[]>([]);
  const line = useAnimatedStyle(() => {
    const { x, width } = underlineFrame(frames, position.value);
    return { transform: [{ translateX: x + (width - 40) / 2 }, { scaleX: width / 40 }] };
  });
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      {labels.map((label, i) => (
        <Pressable key={label} accessibilityRole="tab" accessibilityState={{ selected: index === i }}
          onPress={() => onChange(i)}
          onLayout={({ nativeEvent: { layout } }) => setFrames((prev) => {
            if (prev[i]?.x === layout.x && prev[i]?.width === layout.width) return prev;
            const next = [...prev];
            next[i] = layout;
            return next;
          })}
          style={{ minHeight: 44, flexShrink: 1, justifyContent: 'center', paddingHorizontal: 2 }}>
          <Text style={{ fontSize: 15, lineHeight: 23, fontWeight: '500', color: index === i ? c.text : c.muted }}>
            {label}
          </Text>
        </Pressable>
      ))}
      <Animated.View pointerEvents="none" style={[{ position: 'absolute', bottom: 1, left: 0,
        width: 40, height: 2, borderRadius: 1, backgroundColor: c.text }, line]} />
    </View>
  );
}
