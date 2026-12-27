import { animateTo } from './motion';
import { Text } from './Typography';
import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated, Modal, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FigmaIcon, type IconName } from './FigmaIcon';
import { Glass } from './Glass';
import { useTheme } from './theme';

export type MenuAnchor = { x: number; y: number; width: number; height: number };

/** Positioned beside the card's action button, rather than in a bottom sheet. */
export function MemoMenu({ anchor, pinned, archived,onArchive, onClose, onPin, onEdit, onDelete }: {
  archived:boolean;onArchive():void;anchor: MenuAnchor; pinned: boolean; onClose(): void; onPin(): void; onEdit(): void; onDelete(): void;
}) {
  const c = useTheme(), { width, height } = useWindowDimensions(), insets = useSafeAreaInsets();
  const progress = useRef(new Animated.Value(0)).current;
  const backdrop = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(.88)).current;
  const reduced = useRef(false), closing = useRef(false);
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  const menuWidth = Math.min(160, width - 24), menuHeight = 193;
  const openUp = anchor.y + anchor.height + 214 > height - insets.bottom;
  const left = Math.max(12, Math.min(width - menuWidth - 12, anchor.x + anchor.width + 4 - menuWidth));
  const top = Math.max(insets.top + 6, Math.min(height - insets.bottom - menuHeight - 6,
    openUp ? anchor.y - menuHeight - 6 : anchor.y + anchor.height + 6));

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (!active || closing.current) return;
      reduced.current = value;
      animation.current = Animated.parallel([
        animateTo(scale, 1, value ? 0 : 180),
        animateTo(progress, 1, value ? 0 : 180),
        animateTo(backdrop, 1, value ? 0 : 220),
      ]);
      animation.current.start();
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reduced.current = value; });
    return () => { active = false; subscription.remove(); animation.current?.stop(); };
  }, [progress, backdrop, scale]);

  const dismiss = (after?: () => void) => {
    if (closing.current) return;
    closing.current = true;
    animation.current?.stop();
    animation.current = Animated.parallel([
      animateTo(scale, .92, reduced.current ? 0 : 160),
      animateTo(progress, 0, reduced.current ? 0 : 160),
      animateTo(backdrop, 0, reduced.current ? 0 : 200),
    ]);
    animation.current.start(({ finished }) => { if (finished) { onClose(); after?.(); } });
  };

  const item = (label: string, icon: IconName, action: () => void, danger = false) => <Pressable accessibilityRole="menuitem" onPress={() => dismiss(action)} style={({ pressed }) => ({ height: 42, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 11, backgroundColor: pressed ? danger ? '#c0452f14' : c.mix('#ffffff8c', '#ffffff12') : 'transparent' })}>
    <FigmaIcon name={icon} size={17} color={danger ? c.mix('#c0452f', '#ef7a62') : c.mix('#6d7074', '#8d9094')} />
    <Text style={{ fontSize: 14, color: danger ? c.mix('#c0452f', '#ef7a62') : c.mix('#2b2d30', '#c5c7cb') }}>{label}</Text>
  </Pressable>;

  return <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={() => dismiss()}>
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdrop, backgroundColor: c.mix('#1e1e1c14', '#ffffff1b') }]} />
    <Pressable accessibilityLabel="关闭小记菜单" style={StyleSheet.absoluteFill} onPress={() => dismiss()} />
    <Animated.View accessibilityViewIsModal accessibilityRole="menu" style={{ position: 'absolute', left, top, width: menuWidth, padding: 6, borderWidth: 1, borderRadius: 18, borderColor: c.mix('#ffffff8c', '#ffffff17'), boxShadow: c.dark ? '0px 16px 40px #0006' : '0px 16px 40px #1e1e1c29', opacity: progress, transformOrigin: openUp ? 'bottom right' : 'top right', transform: [{ scale }] }}>
      <Glass radius={28} saturation={1.8} color={c.mix('rgba(250,250,248,.84)', 'rgba(54,55,59,.92)')} style={{ borderRadius: 18 }} />
      {item(pinned ? '取消置顶' : '置顶', 'pin', onPin)}
      {item('修改', 'edit', onEdit)}{item(archived?'取消归档':'归档','folder',onArchive)}
      <View style={{ height: 1, marginVertical: 4, marginHorizontal: 8, backgroundColor: c.mix('#0000000f', '#ffffff14') }} />
      {item('删除', 'trash', onDelete, true)}
    </Animated.View>
  </Modal>;
}
