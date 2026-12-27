import { Text } from './Typography';
import { Children, cloneElement, createContext, isValidElement, useContext, useRef, useState, type ElementRef, type PropsWithChildren, type ReactElement, type RefObject } from 'react';
import { ScrollView, StyleSheet, View, type LayoutChangeEvent, type ScrollViewProps, type StyleProp, type ViewStyle } from 'react-native';
import { create } from 'zustand';
import { BlurTargetView, BlurView } from 'expo-blur';
import { useTheme } from './theme';

export type SurfaceRef = RefObject<ElementRef<typeof View> | null>;
export const useSurfaceTarget = create<{ target?: SurfaceRef }>(() => ({}));
const BlurTarget = createContext<RefObject<ElementRef<typeof View> | null> | undefined>(undefined);

// Native Modal content lives in a separate window, outside this capture target.
export function GlassProvider({ children }: PropsWithChildren) {
  const target = useRef<ElementRef<typeof View> | null>(null);
  return <BlurTarget.Provider value={target}><BlurTargetView ref={target} style={{ flex: 1 }}>{children}</BlurTargetView></BlurTarget.Provider>;
}

export function Glass({ radius = 30, color, style, target: explicitTarget, saturation = 1, root = true }: { radius?: number; color?: string; style?: StyleProp<ViewStyle>; target?: SurfaceRef; saturation?: number; root?: boolean }) {
  const inheritedTarget = useContext(BlurTarget), c = useTheme();
  const target = explicitTarget ?? (root ? inheritedTarget : undefined);
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, style]}>
    <BlurView blurTarget={target} blurMethod={target ? 'dimezisBlurView' : 'none'} intensity={Math.min(100, radius)} blurReductionFactor={1} tint={c.dark ? 'dark' : 'light'} style={[StyleSheet.absoluteFill, saturation === 1 ? undefined : { filter: [{ saturate: saturation }] }]} />
    {!!color && <View style={[StyleSheet.absoluteFill, { backgroundColor: color }]} />}
  </View>;
}

// Blur overlays must stay outside their own target. Render the active date label
// over the scroll target, with the next label pushing it away as in CSS sticky.
export function StickyGlassScroll({ children, stickyHeaderIndices = [], labels, ...props }: ScrollViewProps & { labels: string[] }) {
  const target = useRef<ElementRef<typeof View> | null>(null), c = useTheme();
  const [offset, setOffset] = useState(0);
  const [layouts, setLayouts] = useState<Record<number, { y: number; height: number }>>({});
  let active = -1;
  stickyHeaderIndices.forEach((index, i) => { if (layouts[index] && offset >= layouts[index].y) active = i; });
  const current = layouts[stickyHeaderIndices[active]], next = layouts[stickyHeaderIndices[active + 1]];
  const shift = current && next ? Math.min(0, next.y - offset - current.height) : 0;
  const content = Children.toArray(children).map((child, index) => {
    if (!stickyHeaderIndices.includes(index) || !isValidElement(child)) return child;
    const element = child as ReactElement<{ style?: StyleProp<ViewStyle>; onLayout?: (event: LayoutChangeEvent) => void }>;
    return cloneElement(element, {
      style: [element.props.style, { opacity: stickyHeaderIndices[active] === index ? 0 : 1 }],
      onLayout: event => {
        const { y, height } = event.nativeEvent.layout;
        setLayouts(previous => previous[index]?.y === y && previous[index]?.height === height ? previous : { ...previous, [index]: { y, height } });
      },
    });
  });
  return <View style={{ flex: 1 }}>
    <BlurTargetView ref={target} style={{ flex: 1 }}>
      <ScrollView {...props} scrollEventThrottle={16} onScroll={event => setOffset(event.nativeEvent.contentOffset.y)}>{content}</ScrollView>
    </BlurTargetView>
    {active >= 0 && current && <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: current.height, transform: [{ translateY: shift }], overflow: 'hidden' }}>
      <Glass target={target} radius={10} color={c.mix('rgba(247,246,242,.92)', 'rgba(33,34,37,.9)')} />
      <View style={{ width: '100%', maxWidth: 690, alignSelf: 'center', paddingHorizontal: 22, paddingVertical: 8 }}><Text accessibilityRole="header" style={{ color: c.mix('#7d8077', '#888888'), fontSize: 12, fontWeight: '600' }}>{labels[active]}</Text></View>
    </View>}
  </View>;
}
