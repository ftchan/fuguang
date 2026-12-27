import { View, useWindowDimensions } from 'react-native';
import { useTheme } from './theme';

// Fixed article geometry: no empty-state illustration or rise-in animation.
export function ReadingPlaceholder() {
  const c = useTheme(), { width } = useWindowDimensions();
  return <View accessibilityLabel="正在读取笔记" accessibilityRole="progressbar" style={{ flex: 1, paddingTop: 16, paddingHorizontal: Math.max(20, Math.min(36, width * 0.06)), alignSelf: 'center', width: '100%', maxWidth: 720, gap: 16, backgroundColor: c.background }}>
    <View style={{ width: '72%', height: 36, borderRadius: 6, backgroundColor: c.line }} />
    <View style={{ width: '45%', height: 10, borderRadius: 4, backgroundColor: c.line }} />
    <View style={{ height: 2 }} />
    {[100, 94, 98, 66].map((width, index) => <View key={index} style={{ width: `${width}%`, height: 12, borderRadius: 4, backgroundColor: c.line }} />)}
  </View>;
}
