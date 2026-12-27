import { animateTo } from './motion';
import { getRandomValues } from 'expo-crypto';
import { Text, TextInput } from './Typography';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FigmaIcon, type IconName } from './FigmaIcon';
import { Glass } from './Glass';
import { useTheme } from './theme';

export type ConfirmRequest = { title: string; message: string; confirmLabel?: string; icon?: IconName; destructive?: boolean; requireCode?: boolean; onConfirm(): void };

// Mount for one request; callbacks run only after the closing animation completes.
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest; onClose(): void }) {
  const c = useTheme(), danger = request.destructive === false ? c.mix('#2f3134', '#e6e6e3') : c.mix('#c0452f', '#ef7a62');
  const [code] = useState(() => request.requireCode
    ? String(100000 + getRandomValues(new Uint32Array(1))[0] % 900000) : '');
  const [input, setInput] = useState('');
  const blocked = request.requireCode && (!code || input !== code);
  const opacity = useRef(new Animated.Value(0)).current, scale = useRef(new Animated.Value(.9)).current;
  const backdrop = useRef(new Animated.Value(0)).current;
  const reduced = useRef(false), closing = useRef(false);
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (!active || closing.current) return;
      reduced.current = value;
      animation.current = Animated.parallel([
        animateTo(scale, 1, value ? 0 : 240),
        animateTo(opacity, 1, value ? 0 : 240),
        animateTo(backdrop, 1, value ? 0 : 200),
      ]);
      animation.current.start();
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reduced.current = value; });
    return () => { active = false; subscription.remove(); animation.current?.stop(); };
  }, [opacity, scale, backdrop]);
  const close = (confirm = false) => {
    if (closing.current || (confirm && blocked)) return;
    closing.current = true;
    animation.current?.stop();
    animation.current = Animated.parallel([
      animateTo(scale, .94, reduced.current ? 0 : 180),
      animateTo(opacity, 0, reduced.current ? 0 : 180),
      animateTo(backdrop, 0, reduced.current ? 0 : 200),
    ]);
    animation.current.start(({ finished }) => { if (finished) { onClose(); if (confirm) request.onConfirm(); } });
  };
  return <Modal transparent visible animationType="none" statusBarTranslucent onRequestClose={() => close()}>
    <Animated.View style={[StyleSheet.absoluteFill, { opacity: backdrop }]}><Glass radius={6} color={c.mix('#1e1e1c47', '#00000059')} /></Animated.View>
    <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="取消删除" onPress={() => close()} />
    <SafeAreaView pointerEvents="box-none" style={{ flex: 1, justifyContent: 'center', alignItems: 'center', padding: 32 }}>
      <Animated.View accessibilityViewIsModal style={{ width: '100%', maxWidth: 300, maxHeight: '100%', paddingTop: 24, paddingHorizontal: 20, paddingBottom: 16, borderRadius: 24, borderWidth: 1, borderColor: c.mix('#ffffff99', '#ffffff17'), boxShadow: c.dark ? '0px 24px 60px #00000073' : '0px 24px 60px #14141238', opacity, transform: [{ scale }] }}>
        <Glass radius={30} saturation={1.6} color={c.mix('rgba(250,250,248,.82)', 'rgba(52,53,57,.95)')} style={{ borderRadius: 24 }} />
        <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ alignItems: 'center' }}>
          <View style={{ width: 48, height: 48, marginBottom: 14, alignItems: 'center', justifyContent: 'center' }}><FigmaIcon name={request.icon ?? 'trash'} size={23} color={danger} /></View>
          <Text accessibilityRole="header" style={{ color: c.text, fontSize: 16, fontWeight: '700', textAlign: 'center' }}>{request.title}</Text>
          <Text style={{ marginTop: 8, color: c.mix('#7a7c80', '#8d9094'), fontSize: 13, lineHeight: 20.8, textAlign: 'center' }}>{request.message}</Text>
          {request.requireCode && <>
            <Text style={{ color: c.body, marginVertical: 12, textAlign: 'center' }}>
              请输入安全码 <Text style={{ color: c.text, fontWeight: '700', letterSpacing: 2 }}>{code}</Text> 确认删除
            </Text>
            <TextInput accessibilityLabel="安全码" keyboardType="number-pad" autoComplete="off"
              placeholder="输入 6 位安全码" placeholderTextColor={c.muted} value={input}
              onChangeText={value => setInput(value.replace(/\D/g, '').slice(0, 6))}
              style={{ width: '100%', minHeight: 46, backgroundColor: c.field, color: c.text,
                borderRadius: 10, textAlign: 'center', fontSize: 16 }} />
            {input.length === 6 && blocked && <Text accessibilityRole="alert" style={{ marginTop: 8, color: danger }}>
              安全码不正确，请重新输入
            </Text>}
          </>}
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 10, marginTop: 20 }}>
          <Pressable accessibilityRole="button" onPress={() => close()} style={{ flex: 1, height: 44, borderRadius: 14, backgroundColor: c.mix('#0000000d', '#ffffff0d'), alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>取消</Text></Pressable>
          <Pressable accessibilityRole="button" disabled={blocked} onPress={() => close(true)} style={{ opacity: blocked ? 0.4 : 1, flex: 1, height: 44, borderRadius: 14, backgroundColor: danger, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: request.destructive === false ? c.mix('#fff', '#18191b') : '#fff', fontSize: 14, fontWeight: '600' }}>{request.confirmLabel ?? '删除'}</Text></Pressable>
        </View>
      </Animated.View>
    </SafeAreaView>
  </Modal>;
}
