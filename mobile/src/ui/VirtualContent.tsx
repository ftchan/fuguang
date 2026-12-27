import {
  Children,
  Fragment,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  Animated,
  FlatList,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type LayoutChangeEvent,
  type StyleProp,
  type ViewStyle,
  type RefreshControlProps,
} from 'react-native';
import type { CellRendererProps } from '@react-native/virtualized-lists';
import { BlurTargetView } from 'expo-blur';
import { Glass, type SurfaceRef } from './Glass';
import { Text } from './Typography';
import { useTheme } from './theme';

type Row = { key: string; content: ReactNode; label?: string };
type Frame = { y: number; height: number };
const CellContext = createContext<{ active?: string; measure(key: string, frame: Frame): void }>({ measure() {} });
function flatten(children: ReactNode, prefix = ''): Row[] {
  return Children.toArray(children).flatMap((content, index): Row[] => {
    const key = `${prefix}${isValidElement(content) && content.key != null ? String(content.key) : index}`;
    return isValidElement<{ children?: ReactNode }>(content) && content.type === Fragment
      ? flatten(content.props.children, `${key}/`)
      : [{ key, content }];
  });
}
const renderRow = ({ item }: { item: Row }) => <>{item.content}</>;
function Cell({ item, children, onLayout, style, onFocusCapture }: CellRendererProps<Row>) {
  const state = useContext(CellContext);
  return (
    <View
      onFocusCapture={onFocusCapture}
      style={[style, { opacity: state.active === item.key ? 0 : 1 }]}
      onLayout={(event: LayoutChangeEvent) => {
        onLayout?.(event);
        if (item.label) state.measure(item.key, event.nativeEvent.layout);
      }}
    >
      {children}
    </View>
  );
}

// Mount a bounded window. The date overlay stays outside its own blur target.
export function VirtualContent({
  children,
  contentStyle,
  stickyHeaderIndices = [],
  labels = [],
  onEndReached,
  resetKey,
  preserveInstance = false,
  refreshControl,
}: {
  refreshControl?: ReactElement<RefreshControlProps>;
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  stickyHeaderIndices?: number[];
  labels?: string[];
  onEndReached?(): void;
  resetKey?: string;
  preserveInstance?: boolean;
}) {
  const c = useTheme(),
    target: SurfaceRef = useRef(null);
  const list = useRef<FlatList<Row>>(null);
  const rows = useMemo(
    () => flatten(children).map((row, index): Row => ({ ...row, label: labels[stickyHeaderIndices.indexOf(index)] })),
    [children, stickyHeaderIndices, labels],
  );
  const headers = useRef<Row[]>([]);
  headers.current = rows.filter((row) => row.label);
  const frames = useRef(new Map<string, Frame>()),
    offset = useRef(0);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [overlay, setOverlay] = useState<{ key: string; label: string; height: number; nextY?: number }>();
  const bounds = useRef({ from: -Infinity, to: Infinity });
  const update = useCallback(() => {
    let active: Row | undefined, next: Frame | undefined;
    for (const row of headers.current) {
      const frame = frames.current.get(row.key);
      if (!frame) continue;
      if (frame.y <= offset.current) active = row;
      else {
        next = frame;
        break;
      }
    }
    const frame = active && frames.current.get(active.key);
    bounds.current = { from: frame?.y ?? -Infinity, to: next?.y ?? Infinity };
    const value =
      active && frame ? { key: active.key, label: active.label!, height: frame.height, nextY: next?.y } : undefined;
    setOverlay((previous) =>
      previous?.key === value?.key &&
      previous?.height === value?.height &&
      previous?.nextY === value?.nextY &&
      previous?.label === value?.label
        ? previous
        : value,
    );
  }, []);
  useLayoutEffect(() => {
    offset.current = 0;
    scrollY.setValue(0);
    frames.current.clear();
    setOverlay(undefined);
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [resetKey, scrollY]);
  useLayoutEffect(() => {
    const keys = new Set(headers.current.map((row) => row.key));
    for (const key of frames.current.keys()) if (!keys.has(key)) frames.current.delete(key);
    update();
  }, [rows, update]);
  // The native driver moves the pinned label. Only crossing a date boundary
  // needs a React update, even on devices delivering 120 scroll events/s.
  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: true,
        listener: (event: NativeSyntheticEvent<NativeScrollEvent>) => {
          const y = event.nativeEvent.contentOffset.y;
          offset.current = y;
          if (y < bounds.current.from || y >= bounds.current.to) update();
        },
      }),
    [scrollY, update],
  );
  const shift = useMemo(
    () =>
      overlay?.nextY == null || overlay.height <= 0
        ? 0
        : scrollY.interpolate({
            inputRange: [overlay.nextY - overlay.height, overlay.nextY],
            outputRange: [0, -overlay.height],
            extrapolate: 'clamp',
          }),
    [overlay, scrollY],
  );
  const measure = useCallback(
    (key: string, frame: Frame) => {
      frames.current.set(key, frame);
      update();
    },
    [update],
  );
  const context = useMemo(() => ({ active: overlay?.key, measure }), [overlay?.key, measure]);
  return (
    <View style={{ flex: 1 }}>
      <BlurTargetView ref={target} style={{ flex: 1 }}>
        <CellContext.Provider value={context}>
          <Animated.FlatList<Row>
            refreshControl={refreshControl}
            alwaysBounceVertical
            ref={list}
            key={preserveInstance ? undefined : resetKey}
            data={rows}
            keyExtractor={(row) => row.key}
            renderItem={renderRow}
            CellRendererComponent={Cell}
            onEndReached={onEndReached}
            onEndReachedThreshold={0.5}
            extraData={context}
            initialNumToRender={12}
            maxToRenderPerBatch={8}
            windowSize={7}
            removeClippedSubviews={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={contentStyle}
            scrollEventThrottle={16}
            onScroll={stickyHeaderIndices.length ? onScroll : undefined}
          />
        </CellContext.Provider>
      </BlurTargetView>
      {overlay && (
        <Animated.View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: overlay.height,
            transform: [{ translateY: shift }],
            overflow: 'hidden',
          }}
        >
          <Glass target={target} radius={10} color={c.mix('rgba(247,246,242,.92)', 'rgba(33,34,37,.9)')} />
          <View
            style={{ width: '100%', maxWidth: 690, alignSelf: 'center', paddingHorizontal: 22, paddingVertical: 8 }}
          >
            <Text
              accessibilityRole="header"
              style={{ color: c.mix('#7d8077', '#888888'), fontSize: 12, fontWeight: '600' }}
            >
              {overlay.label}
            </Text>
          </View>
        </Animated.View>
      )}
    </View>
  );
}
