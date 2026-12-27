import { animateTo, useReducedMotion } from './motion';
import { useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { Text } from './Typography';
import { FigmaIcon } from './FigmaIcon';
import { useTheme } from './theme';

export function LibrarySwipeItem({ id, pinned, opened, onOpen, onPin, onDelete, children }: PropsWithChildren<{ id: string; pinned: boolean; opened: boolean; onOpen(id: string | null): void; onPin(): void; onDelete(): void }>) {
  const c = useTheme(), reduced = useReducedMotion(), x = useRef(new Animated.Value(0)).current;
  const [measured, setMeasured] = useState(144);
  const state = useRef({ opened, distance: Math.min(144, measured), reduced, onOpen });
  state.current = { opened, distance: Math.min(144, measured), reduced, onOpen };
  const start = useRef(0), offset = useRef(0);
  const settle = (target: number) => { offset.current = target; animateTo(x, target, state.current.reduced ? 0 : 200, 'pixels').start(); };
  useEffect(() => { settle(opened ? -Math.min(144, measured) : 0); }, [opened, measured]);
  const pan = useMemo(() => Gesture.Pan().activeOffsetX([-18, 18]).failOffsetY([-18, 18]).maxPointers(1).runOnJS(true)
    .onStart(() => { x.stopAnimation(value => { start.current = value; offset.current = value; }); })
    .onUpdate(event => { offset.current = Math.max(-state.current.distance, Math.min(0, start.current + event.translationX)); x.setValue(offset.current); })
    .onEnd((event, success) => {
      if (!success) return;
      const open = event.velocityX < -450 || (event.velocityX < 450 && offset.current < -state.current.distance * .4);
      state.current.onOpen(open ? id : null); settle(open ? -state.current.distance : 0);
    }).onFinalize((_event, success) => { if (!success) settle(state.current.opened ? -state.current.distance : 0); }), [id, x]);
  return <View onLayout={event => setMeasured(event.nativeEvent.layout.width)} style={{ width: '100%', overflow: 'hidden', borderRadius: 10 }}>
    <View pointerEvents={opened ? 'auto' : 'none'} accessibilityElementsHidden={!opened} importantForAccessibility={opened ? 'auto' : 'no-hide-descendants'} style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: Math.min(144, measured), flexDirection: 'row' }}>
      <Pressable accessibilityLabel={pinned ? '取消置顶知识库' : '置顶知识库'} onPress={onPin} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: c.soft }}><FigmaIcon name="pin" size={20} color={c.text} /><Text style={{ fontSize: 12, color: c.text, textAlign: 'center' }}>{pinned ? '取消置顶' : '置顶'}</Text></Pressable>
      <Pressable accessibilityLabel="删除知识库" onPress={onDelete} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: c.danger }}><FigmaIcon name="trash" size={20} color="#fff" /><Text style={{ fontSize: 12, color: '#fff' }}>删除</Text></Pressable>
    </View>
    <GestureDetector gesture={pan}><Animated.View style={{ backgroundColor: c.background, transform: [{ translateX: x }] }}><View pointerEvents={opened ? 'none' : 'auto'}>{children}</View>{opened && <Pressable accessibilityLabel="收起知识库操作" onPress={() => onOpen(null)} style={{ position: 'absolute', inset: 0 }} />}</Animated.View></GestureDetector>
  </View>;
}
