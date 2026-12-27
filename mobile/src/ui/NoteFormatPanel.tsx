import type { FormatState } from '@yumo/editor-core/types.ts';
import { AlignCenter, AlignLeft, AlignRight, Check } from 'lucide-react-native';
import { Pressable, View } from 'react-native';
import { Text } from './Typography';
import { useTheme } from './theme';

export type FormatAction = 'paragraphStyle' | 'textAlign' | 'fontSize' | 'color' | 'highlight';
const colors = [
  ['红', '#da3633', '#ffcaca'], ['橙', '#bc5609', '#ffdaa7'], ['黄', '#a87b0a', '#fff1a0'],
  ['绿', '#16854d', '#b7f1ce'], ['蓝', '#127ee2', '#b7dcff'], ['紫', '#9652da', '#e5ceff'],
] as const;

export function NoteFormatPanel({ current, apply }: {
  current: FormatState;
  apply: (action: FormatAction, value: string) => void;
}) {
  const c = useTheme();
  const label = (text: string) => <Text style={{ color: c.muted, fontSize: 13, marginBottom: 8 }}>{text}</Text>;
  const row = { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 16 } as const;
  function option(action: FormatAction, value: string, name: string, selected: boolean, icon?: typeof AlignLeft) {
    const Icon = icon;
    const color = selected ? c.accent : c.text;
    return <Pressable key={value} accessibilityRole="button" accessibilityLabel={name}
      accessibilityState={{ selected }} onPress={() => apply(action, value)}
      style={({ pressed }) => ({ minWidth: 44, minHeight: 44, paddingHorizontal: 9, borderRadius: 10,
        alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 5,
        backgroundColor: pressed || selected ? c.soft : c.field })}>
      {Icon && <Icon size={17} color={color}/>}
      <Text style={{ fontSize: 14, color }}>{name}</Text>
    </Pressable>;
  }
  return <View style={{ paddingVertical: 8 }}>
    {label('段落样式')}
    <View style={row}>{['正文', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6'].map((name, i) =>
      option('paragraphStyle', String(i), name, current.level === i))}</View>
    {label('段落对齐')}
    <View style={row}>
      {option('textAlign', 'left', '左对齐', current.alignment === 'left', AlignLeft)}
      {option('textAlign', 'center', '居中', current.alignment === 'center', AlignCenter)}
      {option('textAlign', 'right', '右对齐', current.alignment === 'right', AlignRight)}
    </View>
    {label('字号（px）')}
    <View style={row}>{['', '12', '14', '16', '18', '20', '24', '28', '32', '36', '48', '64', '72', '96'].map(size =>
      option('fontSize', size, size || '默认', current.fontSize === size))}</View>
    {(['color', 'highlight'] as const).map(kind => {
      const title = kind === 'color' ? '文字颜色' : '高亮';
      return <View key={kind}>
        {label(title)}
        <View style={row}>
          {option(kind, '', kind === 'color' ? '默认' : '清除', !current[kind])}
          {colors.map(([name, ink, fill]) => {
            const value = kind === 'color' ? ink : fill;
            const selected = current[kind] === value;
            return <Pressable key={value} accessibilityRole="button" accessibilityLabel={name + '色' + title}
              accessibilityState={{ selected }} onPress={() => apply(kind, value)}
              style={({ pressed }) => ({ width: 44, height: 44, borderRadius: 12, alignItems: 'center',
                justifyContent: 'center', backgroundColor: pressed || selected ? c.soft : c.field })}>
              <View style={{ backgroundColor: value, borderRadius: 14, width: 28, height: 28,
                alignItems: 'center', justifyContent: 'center' }}>
                {selected && <Check size={18} color={kind === 'color' ? '#fff' : '#20201f'}/>}
              </View>
            </Pressable>;
          })}
        </View>
      </View>;
    })}
  </View>;
}
