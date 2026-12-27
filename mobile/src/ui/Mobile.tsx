import { Pressable, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import icons from './mobile-icons.json';
import { Text } from './Typography';
import { useTheme } from './theme';

export type SymbolName = keyof typeof icons;
export function SymbolIcon({ name, size = 23, color }: { name: SymbolName; size?: number; color?: string }) {
  const c = useTheme();
  return <SvgXml xml={icons[name]} width={size} height={size} color={color ?? c.text} />;
}
export function Action({ name, label, onPress }: { name: SymbolName; label: string; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: pressed ? 0.55 : 1,
      })}
    >
      <SymbolIcon name={name} />
    </Pressable>
  );
}
export function Sections({
  labels,
  index,
  onChange,
  action,
}: {
  labels: string[];
  index: number;
  onChange(i: number): void;
  action?: React.ReactNode;
}) {
  const c = useTheme();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: labels.length > 2 ? 10 : 18,
      }}
    >
      {labels.map((label, i) => (
        <Pressable
          key={label}
          accessibilityRole="tab"
          accessibilityState={{ selected: index === i }}
          onPress={() => onChange(i)}
          style={{
            minHeight: 44,
            flexShrink: 1,
            justifyContent: 'center',
            paddingHorizontal: 2,
          }}
        >
          <Text
            style={{
              fontSize: 15,
              lineHeight: 23,
              color: index === i ? c.text : c.muted,
              fontWeight: index === i ? '600' : '400',
            }}
          >
            {label}
          </Text>
          {index === i && <View style={{ position: 'absolute', height: 2, left: 2, right: 2, bottom: 1,
            backgroundColor: c.text, borderRadius: 1 }} />}
        </Pressable>
      ))}
      {action && <View style={{ marginLeft: 'auto', marginRight: -10 }}>{action}</View>}
    </View>
  );
}
