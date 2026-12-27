import { useEffect, useRef, type PropsWithChildren, type ReactNode } from 'react';
import { Animated, Pressable, View, type SwitchProps } from 'react-native';
import { Text } from './Typography';
import { FigmaIcon } from './FigmaIcon';
import { useTheme } from './theme';
import { animateTo, useReducedMotion } from './motion';

export function SettingsSection({ title, footnote, children }: PropsWithChildren<{ title?: string; footnote?: string }>) {
  const c = useTheme();
  return <View style={{ marginTop: 20 }}>
    {!!title && <Text style={{ color: c.muted, fontSize: 13, fontWeight: '500', marginHorizontal: 0, marginBottom: 8 }}>{title}</Text>}
    <View>{children}</View>
    {!!footnote && <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19, marginHorizontal: 4, marginTop: 8 }}>{footnote}</Text>}
  </View>;
}
export function SettingsLine({ title, detail, value, onPress, children, danger = false }: { title: string; detail?: string; value?: string; onPress?(): void; children?: ReactNode; danger?: boolean }) {
  const c = useTheme();
  const body = <><View style={{ flex: 1, minWidth: 0, gap: 3 }}><Text style={{ color: danger ? c.danger : c.text, fontSize: 16, fontWeight: '500' }}>{title}</Text>{!!detail && <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>{detail}</Text>}</View>{!!value && <Text style={{ flexShrink: 1, color: c.muted, fontSize: 12, textAlign: 'right' }}>{value}</Text>}{children}{onPress && <FigmaIcon name="chevron" size={15} color={c.mix('#bfc0c3', '#818389')} />}</>;
  const style = { minHeight: 52, paddingHorizontal: 0, paddingVertical: 10, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 12 };
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [style, { opacity: pressed ? .65 : 1 }]}>{body}</Pressable> : <View style={style}>{body}</View>;
}
export function Switch({ value = false, disabled, onValueChange, accessibilityLabel, trackColor, thumbColor }: Pick<SwitchProps, 'value' | 'disabled' | 'onValueChange' | 'accessibilityLabel' | 'trackColor' | 'thumbColor'>) {
  const c = useTheme(), reduced = useReducedMotion(), progress = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => { const animation = animateTo(progress, value ? 1 : 0, reduced ? 0 : 220); animation.start(); return () => animation.stop(); }, [value, reduced, progress]);
  return <Pressable accessibilityRole="switch" accessibilityLabel={accessibilityLabel} accessibilityState={{ checked: value, disabled: !!disabled }} disabled={disabled} onPress={() => onValueChange?.(!value)} hitSlop={9} style={({ pressed }) => ({ width: 44, height: 26, borderRadius: 99, flexShrink: 0, opacity: disabled ? .45 : pressed ? .8 : 1, backgroundColor: value ? trackColor?.true ?? c.mix('#2f3134', '#e6e6e3') : trackColor?.false ?? c.mix('#dcdcd9', '#4a4a4a') })}>
    <Animated.View style={{ position: 'absolute', top: 3, left: 3, width: 20, height: 20, borderRadius: 10, backgroundColor: thumbColor ?? (value ? c.mix('#fff', '#18191b') : '#fff'), boxShadow: '0px 1px 3px #0000002e', transform: [{ translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 18] }) }] }} />
  </Pressable>;
}
export function SettingsToggle({ title, detail, value, onChange, disabled }: { title: string; detail?: string; value: boolean; onChange(value: boolean): void; disabled?: boolean }) {
  return <SettingsLine title={title} detail={detail}><Switch accessibilityLabel={title} disabled={disabled} value={value} onValueChange={onChange} /></SettingsLine>;
}
export function SettingsChoice({ title, selected, onPress, disabled = false, leading }: {
  title: string; selected: boolean; onPress(): void; disabled?: boolean; leading?: ReactNode;
}) {
  const c = useTheme();
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected, disabled }}
      disabled={disabled} onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 48, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10,
        flexDirection: 'row', alignItems: 'center', gap: 12, opacity: disabled ? 0.45 : 1,
        backgroundColor: selected ? c.soft : pressed ? c.field : 'transparent',
      })}>
      {leading}
      <Text style={{ flex: 1, color: selected ? c.accent : c.text, fontSize: 15, fontWeight: selected ? '600' : '400' }}>
        {title}
      </Text>
      <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1.5,
        borderColor: selected ? c.accent : c.muted, alignItems: 'center', justifyContent: 'center' }}>
        {selected && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent }} />}
      </View>
    </Pressable>
  );
}
