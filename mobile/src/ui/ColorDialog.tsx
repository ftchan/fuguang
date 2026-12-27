import { useState } from 'react';
import { Pressable, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Text, TextInput } from './Typography';
import { useTheme } from './theme';

export function ColorDialog({ value, onChange, onClose, inline = false }: { value: string; onChange(color: string): void; onClose(): void; inline?: boolean }) {
  const c = useTheme(), [hex, setHex] = useState(value.slice(0, 7)), [width, setWidth] = useState(1);
  const valid = /^#[0-9a-f]{6}$/i.test(hex);
  const channels = [1, 3, 5].map(offset => parseInt((valid ? hex : value).slice(offset, offset + 2), 16));
  const change = (index: number, amount: number) => setHex('#' + channels.map((channel, i) => Math.round(i === index ? Math.max(0, Math.min(255, amount)) : channel).toString(16).padStart(2, '0')).join(''));
  return <View style={inline ? { gap: 12 } : { position: 'absolute', inset: -4, zIndex: 10, justifyContent: 'center', backgroundColor: c.sheet, borderRadius: 18, padding: 18, borderWidth: 1, borderColor: c.line, gap: 12 }}>
    {!inline && <Text accessibilityRole="header" style={{ color: c.text, fontSize: 17, fontWeight: '600' }}>自定义颜色</Text>}
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 42, height: 42, borderRadius: 10, backgroundColor: valid ? hex : value, borderWidth: 1, borderColor: c.line }} />
      <TextInput accessibilityLabel="十六进制颜色" value={hex} onChangeText={setHex} autoCapitalize="none" autoCorrect={false} maxLength={7} style={{ flex: 1, height: 44, borderWidth: 1, borderColor: c.line, borderRadius: 10, paddingHorizontal: 12, color: c.text }} />
    </View>
    {['红', '绿', '蓝'].map((label, index) => {
      const color = (amount: number) => `rgb(${channels.map((v, i) => i === index ? amount : v).join(',')})`;
      return <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Text style={{ color: c.body, width: 20 }}>{label}</Text>
        <View accessibilityRole="adjustable" accessibilityLabel={`${label}色`} accessibilityValue={{ min: 0, max: 255, now: channels[index] }} accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={event => change(index, channels[index] + (event.nativeEvent.actionName === 'increment' ? 5 : -5))} onLayout={event => setWidth(event.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderGrant={event => change(index, event.nativeEvent.locationX / width * 255)} onResponderMove={event => change(index, event.nativeEvent.locationX / width * 255)} style={{ flex: 1, height: 40, justifyContent: 'center' }}>
          <Svg pointerEvents="none" width="100%" height="18"><Defs><LinearGradient id={`channel${index}`}><Stop offset="0" stopColor={color(0)} /><Stop offset="1" stopColor={color(255)} /></LinearGradient></Defs><Rect width="100%" height="18" rx="9" fill={`url(#channel${index})`} /></Svg>
          <View pointerEvents="none" style={{ position: 'absolute', left: `${channels[index] / 255 * 100}%`, marginLeft: -9, width: 18, height: 26, borderRadius: 9, backgroundColor: color(channels[index]), borderWidth: 2, borderColor: '#fff' }} />
        </View>
      </View>;
    })}
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <Pressable accessibilityRole="button" onPress={onClose} style={{ flex: 1, padding: 12, alignItems: 'center' }}><Text style={{ color: c.body }}>取消</Text></Pressable>
      <Pressable accessibilityRole="button" disabled={!valid} onPress={() => onChange(hex.toLowerCase())} style={{ flex: 1, padding: 12, borderRadius: 12, alignItems: 'center', backgroundColor: c.soft, opacity: valid ? 1 : .4 }}><Text style={{ color: c.text }}>使用此颜色</Text></Pressable>
    </View>
  </View>;
}
