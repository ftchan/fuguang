import { NotoEmoji } from './NotoEmoji';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { Text } from './Typography';
export const avatarTones = [
  { label: '石墨', color: '#3b3e43' },
  { label: '陶土', color: '#ad785f' },
  { label: '灰绿', color: '#71806a' },
  { label: '雾蓝', color: '#748b97' },
  { label: '沙金', color: '#b59a62' },
];
export const defaultTone = avatarTones[0].color;
export function Avatar({
  name = '',
  tone = defaultTone,
  size = 54,
  style,
  emoji,
}: {
  emoji?: string;
  name?: string;
  tone?: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const color = tone || defaultTone;
  const [r, g, b] = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const darkText = r * 0.2126 + g * 0.7152 + b * 0.0722 > 0.179;
  return (
    <View
      style={[
        {
          backgroundColor: color,
          width: size,
          height: size,
          borderRadius: size / 2,
          alignItems: 'center',
          justifyContent: 'center',
        },
        style,
      ]}
    >
      {emoji ? (
        <NotoEmoji id={emoji} size={size * 0.58} />
      ) : (
        !!name && (
          <Text style={{ color: darkText ? '#202124' : '#fff', fontSize: size === 84 ? 32 : 20, fontWeight: '600' }}>
            {Array.from(name.trim())[0] || '?'}
          </Text>
        )
      )}
    </View>
  );
}
