import { animateTo } from './motion';
import { Button as HeroButton } from 'heroui-native';
import { useKeyboardDock } from './useKeyboardDock';
import { Text, TextInput } from './Typography';
import {
  Children,
  memo,
  useCallback,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ElementRef,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import {
  AccessibilityInfo,
  Animated,
  Dimensions,
  useWindowDimensions,
  Alert,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type ViewStyle,
  type StyleProp,
  type RefreshControlProps,
  type KeyboardTypeOptions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { ArrowUp, Square, ArrowLeft, ChevronRight, X, type LucideIcon } from 'lucide-react-native';
import { useTheme } from './theme';
import { FigmaIcon, type IconName } from './FigmaIcon';
import { InkIllustration, type IllustrationScene } from './InkIllustration';
import { BlurTargetView } from 'expo-blur';
import { Glass, StickyGlassScroll, useSurfaceTarget, type SurfaceRef } from './Glass';
import type { Document } from '../domain/document';
import { VirtualContent } from './VirtualContent';

export function navigateBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}
export function message(error: unknown) {
  Alert.alert('未能完成操作', error instanceof Error ? error.message : String(error));
}
export function perform(action: () => Promise<unknown>) {
  void action().catch(message);
}
export { dateLabel, relativeEditTime } from './dateLabels';
import { dateLabel } from './dateLabels';
const SheetActions = createContext(false),
  EmptyActions = createContext(false);
export function Button({
  children,
  leading,
  onPress,
  subtle = false,
  danger = false,
  disabled = false,
  primary = false,
}: PropsWithChildren<{
  leading?: ReactNode;
  onPress(): void;
  subtle?: boolean;
  danger?: boolean;
  disabled?: boolean;
  primary?: boolean;
}>) {
  const c = useTheme(),
    sheet = useContext(SheetActions),
    empty = useContext(EmptyActions),
    plain = subtle || (sheet && !primary);
  const [pressed, setPressed] = useState(false);
  return (
    <HeroButton
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      accessibilityRole="button"
      feedbackVariant="none"
      animation="disable-all"
      isDisabled={disabled}
      onPress={onPress}
      style={{
        minHeight: empty ? 44 : plain ? 48 : 46,
        height: 'auto',
        paddingHorizontal: sheet && plain ? 6 : 16,
        paddingVertical: 11,
        borderRadius: 10,
        backgroundColor: empty || primary ? c.primaryFill : plain && !pressed ? 'transparent' : c.field,
        opacity: disabled ? 0.4 : pressed ? 0.65 : 1,
        justifyContent: sheet && plain ? 'flex-start' : 'center',
      }}
    >
      {leading}
      <Text
        style={{
          flexShrink: 1,
          color: danger ? c.danger : empty || primary ? '#fff' : c.text,
          fontSize: 16,
          lineHeight: 23,
          fontWeight: '500',
        }}
      >
        {children}
      </Text>
    </HeroButton>
  );
}
export function SendButton({ label, onPress, disabled = false, busy = false, stop = false }: {
  label: string; onPress(): void; disabled?: boolean; busy?: boolean; stop?: boolean;
}) {
  const c = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      accessibilityState={{ disabled, busy }} onPress={onPress}
      style={({ pressed }) => ({ width: 44, height: 44, alignItems: 'center',
        justifyContent: 'center', opacity: disabled ? 0.4 : pressed ? 0.7 : 1 })}>
      <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.primaryFill,
        justifyContent: 'center', alignItems: 'center' }}>
        {stop ? <Square size={14} fill="#fff" color="#fff" /> : <ArrowUp size={22} color="#fff" strokeWidth={2.4} />}
      </View>
    </Pressable>
  );
}

export function BarAction({ icon: Icon, label, onPress, disabled = false }: {
  icon: LucideIcon; label: string; onPress(): void; disabled?: boolean;
}) {
  const c = useTheme();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
      disabled={disabled} onPress={onPress} style={({ pressed }) => ({
        width: 44, height: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 10,
        opacity: disabled ? 0.32 : 1, backgroundColor: pressed ? c.field : 'transparent',
      })}>
      <Icon size={21} strokeWidth={1.8} color={c.icon} />
    </Pressable>
  );
}

export function TopBar({
  title,
  onBack = navigateBack,
  action,
  backLabel = '返回',
}: {
  title: string;
  onBack?(): void;
  action?: ReactNode;
  backLabel?: string;
}) {
  const c = useTheme();
  return (
    <View style={{ minHeight: 52, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center' }}>
      <BarAction icon={ArrowLeft} label={backLabel} onPress={onBack} />
      <Text numberOfLines={1} style={{ flex: 1, marginHorizontal: 4, fontSize: 16, fontWeight: '500', color: c.text }}>
        {title}
      </Text>
      {action}
    </View>
  );
}
export function Page({
  children,
  title,
  action,
  header,
  footer,
  overlays,
  onEndReached,
  listKey,
  preserveListInstance = false,
  virtualized = false,
  back = false,
  scroll = true,
  contentStyle,
  stickyHeaderIndices,
  stickyHeaderLabels,
  refreshControl,
}: PropsWithChildren<{
  title: string;
  refreshControl?: React.ReactElement<RefreshControlProps>;
  action?: ReactNode;
  header?: ReactNode;
  footer?: ReactNode;
  overlays?: ReactNode;
  virtualized?: boolean;
  onEndReached?(): void;
  listKey?: string;
  preserveListInstance?: boolean;
  back?: boolean;
  scroll?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  stickyHeaderIndices?: number[];
  stickyHeaderLabels?: string[];
}>) {
  const c = useTheme(),
    insets = useSafeAreaInsets(),
    surface: SurfaceRef = useRef(null);
  useFocusEffect(
    useCallback(() => {
      useSurfaceTarget.setState({ target: surface });
      return () => {
        if (useSurfaceTarget.getState().target === surface) useSurfaceTarget.setState({ target: undefined });
      };
    }, []),
  );
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: c.background,
        paddingTop: insets.top,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <BlurTargetView ref={surface} style={{ flex: 1 }}>
        {header ??
          (back ? (
            <TopBar title={title} action={action} />
          ) : (
            <View style={[styles.header, { minHeight: 56, marginTop: 4, marginBottom: 8 }]}>
              <Text style={{ flex: 1, fontSize: 24, letterSpacing: -0.3, fontWeight: '600', color: c.text }}>{title}</Text>
              {action}
            </View>
          ))}
        {virtualized ? (
          <VirtualContent
            refreshControl={refreshControl}
            onEndReached={onEndReached}
            resetKey={listKey}
            preserveInstance={preserveListInstance}
            contentStyle={[styles.content, back ? { paddingBottom: 48 } : undefined, contentStyle]}
            stickyHeaderIndices={stickyHeaderIndices}
            labels={stickyHeaderLabels}
          >
            {children}
          </VirtualContent>
        ) : scroll && stickyHeaderLabels ? (
          <StickyGlassScroll
            refreshControl={refreshControl}
            labels={stickyHeaderLabels}
            stickyHeaderIndices={stickyHeaderIndices}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.content, back ? { paddingBottom: 48 } : undefined, contentStyle]}
          >
            {children}
          </StickyGlassScroll>
        ) : scroll ? (
          <ScrollView
            refreshControl={refreshControl}
            alwaysBounceVertical
            keyboardShouldPersistTaps="handled"
            stickyHeaderIndices={stickyHeaderIndices}
            contentContainerStyle={[styles.content, back ? { paddingBottom: 48 } : undefined, contentStyle]}
          >
            {Children.toArray(children)}
          </ScrollView>
        ) : (
          children
        )}
      </BlurTargetView>
      {footer}
      {overlays}
    </View>
  );
}
export function Empty({
  title,
  detail,
  action,
  scene,
  icon = 'file',
  style,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
  scene?: IllustrationScene;
  icon?: IconName;
  style?: StyleProp<ViewStyle>;
}) {
  const c = useTheme();
  return (
    <View style={[{ paddingVertical: 28, paddingHorizontal: 20, alignItems: 'center' }, style]}>
      {scene ? (
        <InkIllustration scene={scene} />
      ) : (
        <View style={{ width: 56, height: 56, alignItems: 'center', justifyContent: 'center' }}>
          <FigmaIcon name={icon} size={24} color={c.muted} />
        </View>
      )}
      <Text style={{ color: c.text, fontSize: 15, fontWeight: '600', textAlign: 'center', marginTop: 16 }}>
        {title}
      </Text>
      {!!detail && (
        <Text
          style={{
            color: c.muted,
            maxWidth: 280,
            fontSize: 13,
            textAlign: 'center',
            lineHeight: 21,
            marginTop: 6,
          }}
        >
          {detail}
        </Text>
      )}
      {!!action && (
        <EmptyActions.Provider value={true}>
          <View style={{ marginTop: 18 }}>{action}</View>
        </EmptyActions.Provider>
      )}
    </View>
  );
}
export function SheetAction({
  icon,
  title,
  detail,
  onPress,
  danger = false,
  disabled = false,
  plain = true,
}: {
  icon: IconName;
  title: string;
  detail?: string;
  onPress(): void;
  danger?: boolean;
  disabled?: boolean;
  plain?: boolean;
}) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: detail ? 58 : 48,
        paddingVertical: 5,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 6,
        borderRadius: 10,
        backgroundColor: pressed ? c.field : 'transparent',
        opacity: disabled ? 0.35 : 1,
      })}
    >
      <View
        style={{
          width: plain ? 24 : 36,
          height: 36,
          borderRadius: plain ? 0 : 12,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: plain ? 'transparent' : danger ? c.mix('#f8e9e4', '#ef7a6224') : c.mix('#efeff0', '#3e3e3e'),
        }}
      >
        <FigmaIcon
          name={icon}
          size={plain ? 20 : 18}
          color={danger ? c.danger : plain ? c.mix('#55585d', '#c4c6c9') : c.mix('#66696e', '#a0a3a8')}
        />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text
          style={{
            color: danger ? c.danger : c.text,
            fontSize: 16,
            fontWeight: '500',
          }}
        >
          {title}
        </Text>
        {!!detail && <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>{detail}</Text>}
      </View>
      {!danger && <FigmaIcon name="chevron" size={15} color={c.muted} />}
    </Pressable>
  );
}
export function Section({ children, title, action }: PropsWithChildren<{ title: string; action?: ReactNode }>) {
  const c = useTheme();
  return (
    <View style={{ gap: 12, marginBottom: 28 }}>
      <View style={styles.row}>
        <Text style={{ flex: 1, color: c.muted, fontSize: 13 }}>{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}
export function Field({
  value,
  onChangeText,
  placeholder,
  multiline = false,
  maxLength,
  autoFocus = false,
  keyboardType,
}: {
  value: string;
  onChangeText(value: string): void;
  placeholder: string;
  multiline?: boolean;
  maxLength?: number;
  autoFocus?: boolean;
  keyboardType?: KeyboardTypeOptions;
}) {
  const c = useTheme(),
    [focused, setFocused] = useState(false);
  return (
    <TextInput
      keyboardType={keyboardType}
      accessibilityLabel={placeholder}
      autoFocus={autoFocus}
      maxLength={maxLength}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      placeholder={placeholder}
      value={value}
      onChangeText={onChangeText}
      multiline={multiline}
      placeholderTextColor={c.mix('#b0b1a9', '#858585')}
      style={{
        borderWidth: 1,
        borderColor: focused ? c.mix('#bcbec3', '#5a5a5a') : c.mix('#dedee1', '#ffffff24'),
        color: c.text,
        backgroundColor: focused ? c.mix('#fff', '#2e2e2e') : c.mix('#f3f3f4', '#393939'),
        borderRadius: 8,
        paddingHorizontal: 14,
        paddingVertical: multiline ? 14 : 0,
        minHeight: multiline ? 90 : 46,
        fontSize: 14,
        textAlignVertical: multiline ? 'top' : 'center',
      }}
    />
  );
}
export type SheetDismiss = (after?: () => void) => void;
const SheetBackdrop = memo(function SheetBackdrop() {
  const c = useTheme();
  return <Glass radius={12} color={c.mix('rgba(30,30,28,.26)', 'rgba(0,0,0,.32)')} />;
});
const SheetFlowContext = createContext<{ register(handler: () => void): () => void } | null>(null);
// Keep one native window and backdrop across the create menu and its forms.
export function SheetFlow({ visible, onClose, children }: PropsWithChildren<{ visible: boolean; onClose(): void }>) {
  const activeDismiss = useRef<(() => void) | null>(null);
  const flow = useMemo(
    () => ({
      register(handler: () => void) {
        activeDismiss.current = handler;
        return () => {
          if (activeDismiss.current === handler) activeDismiss.current = null;
        };
      },
    }),
    [],
  );
  return (
    <Modal
      visible={visible}
      hardwareAccelerated
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => (activeDismiss.current ? activeDismiss.current() : onClose())}
    >
      <View style={{ flex: 1 }}>
        <SheetBackdrop />
        <SheetFlowContext.Provider value={flow}>{children}</SheetFlowContext.Provider>
      </View>
    </Modal>
  );
}
export function Sheet({
  visible,
  title,
  subtitle,
  half = false,
  heightRatio,
  fixedHeight,
  appearance = 'default',
  virtualized = false,
  scroll = true,
  fixedKeyboard = false,
  nativeKeyboardResize = true,
  animateEntrance = true,
  headerActions,
  onOpened,
  onBack,
  onClose,
  children,
  dismissible = true,
}: {
  visible: boolean;
  title: string;
  scroll?: boolean;
  fixedKeyboard?: boolean;
  nativeKeyboardResize?: boolean;
  animateEntrance?: boolean;
  headerActions?: ReactNode;
  onOpened?(): void;
  subtitle?: string;
  half?: boolean;
  heightRatio?: number;
  fixedHeight?: number;
  appearance?: 'default' | 'create';
  virtualized?: boolean;
  onBack?(): void;
  onClose(): void;
  dismissible?: boolean;
  children: ReactNode | ((dismiss: SheetDismiss) => ReactNode);
}) {
  const c = useTheme(),
    { height } = useWindowDimensions(),
    insets = useSafeAreaInsets();
  const flow = useContext(SheetFlowContext);
  const panel = useRef<ElementRef<typeof View>>(null);
  const slide = useRef(new Animated.Value(animateEntrance ? Dimensions.get('screen').height : 0)).current;
  const travel = useRef(Dimensions.get('screen').height);
  const [moving, setMoving] = useState(visible);
  const [openHeight, setOpenHeight] = useState(height);
  const nativeResize = nativeKeyboardResize && !fixedKeyboard && Platform.OS === 'android';
  const keyboard = useKeyboardDock(0, 0, visible && !fixedKeyboard && !nativeResize, true);
  const keyboardShift = useMemo(() => Animated.multiply(keyboard.bottom, -1), [keyboard.bottom]);
  const openedCallback = useRef(onOpened);
  openedCallback.current = onOpened;
  const [present, setPresent] = useState(visible),
    progress = useRef(new Animated.Value(animateEntrance ? 0 : 1)).current;
  const reduced = useRef(false),
    closing = useRef(false),
    closeCallback = useRef(onClose);
  closeCallback.current = onClose;
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      reduced.current = value;
    });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      reduced.current = value;
    });
    return () => {
      subscription.remove();
      slide.stopAnimation();
      progress.stopAnimation();
    };
  }, []);
  const dismiss: SheetDismiss = (after) => {
    if (closing.current || (!dismissible && !after)) return;
    closing.current = true;
    setMoving(true);
    Animated.parallel([
      animateTo(slide, travel.current, reduced.current ? 0 : 220, 'pixels'),
      animateTo(progress, 0, reduced.current ? 0 : 220),
    ]).start(({ finished }) => {
      if (!finished) return;
      setPresent(false);
      setMoving(false);
      closing.current = false;
      (after ?? closeCallback.current)();
    });
  };
  useEffect(() => {
    let active = true,
      firstFrame = 0,
      nextFrame = 0;
    if (visible) {
      closing.current = false;
      setMoving(true);
      slide.setValue(animateEntrance ? Dimensions.get('screen').height : 0);
      setOpenHeight(Math.max(height, Dimensions.get('screen').height - insets.top));
      setPresent(true);
      void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
        if (!active || closing.current) return;
        reduced.current = value;
        progress.setValue(animateEntrance ? 0 : 1);
        firstFrame = requestAnimationFrame(() => {
          const start = (measuredHeight: number) => {
            if (!active || closing.current) return;
            travel.current = measuredHeight > 0 ? measuredHeight : Dimensions.get('screen').height;
            slide.setValue(animateEntrance ? travel.current : 0);
            nextFrame = requestAnimationFrame(() => {
              if (!active || closing.current) return;
              Animated.parallel([
                animateTo(slide, 0, value || !animateEntrance ? 0 : 320, 'pixels'),
                animateTo(progress, 1, value || !animateEntrance ? 0 : 320),
              ]).start(({ finished }) => {
                if (finished && active && !closing.current) {
                  setMoving(false);
                  openedCallback.current?.();
                }
              });
            });
          };
          panel.current?.measure((_x, _y, _width, measuredHeight) => start(measuredHeight));
        });
      });
    } else if (present && !closing.current) dismiss(() => {});
    return () => {
      active = false;
      cancelAnimationFrame(firstFrame);
      cancelAnimationFrame(nextFrame);
    };
  }, [visible]);
  const last = useRef({ title, subtitle, children, half, heightRatio, fixedHeight, onBack, appearance, headerActions });
  useEffect(() => {
    if (visible && flow) return flow.register(() => dismiss());
  }, [flow, visible, dismissible]);
  if (visible)
    last.current = { title, subtitle, children, half, heightRatio, fixedHeight, onBack, appearance, headerActions };
  const content = last.current;
  const explicitHeight =
    content.fixedHeight !== undefined || content.heightRatio || content.half
      ? Math.min(openHeight * 0.88, content.fixedHeight ?? openHeight * (content.heightRatio ?? 0.52))
      : undefined;
  if (!present) return null;
  const body = (
    <View ref={keyboard.ref} onLayout={keyboard.onLayout} style={flow ? StyleSheet.absoluteFill : { flex: 1 }}>
      <Animated.View style={[StyleSheet.absoluteFill, { opacity: progress }]}>
        {!flow && <SheetBackdrop />}
        <Pressable
          disabled={!dismissible}
          accessibilityLabel="关闭面板"
          style={StyleSheet.absoluteFill}
          onPress={() => dismiss()}
        />
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          ...(fixedKeyboard
            ? { top: Math.max(insets.top + 24, openHeight - (content.fixedHeight ?? openHeight * 0.78)) }
            : { bottom: 0, transform: [{ translateY: keyboardShift }] }),
          maxHeight: nativeResize ? '100%' : openHeight * 0.88,
          ...(explicitHeight !== undefined ? { height: explicitHeight } : {}),
        }}
      >
        {/* Keyboard docking and entry motion both stay on the native animation driver. */}
        <Animated.View
          ref={panel}
          onLayout={(event) => {
            if (event.nativeEvent.layout.height > 0) travel.current = event.nativeEvent.layout.height;
          }}
          renderToHardwareTextureAndroid={moving && scroll}
          shouldRasterizeIOS={moving && scroll}
          accessibilityViewIsModal
          style={{
            flexShrink: 1,
            ...(content.fixedHeight !== undefined || content.heightRatio || content.half ? { flex: 1 } : {}),
            transform: [{ translateY: slide }],
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            boxShadow: c.dark ? '0px -12px 40px #00000073' : '0px -12px 40px #1e1e1c1a',
          }}
        >
          <View
            pointerEvents="none"
            style={[
              StyleSheet.absoluteFill,
              {
                borderTopLeftRadius: 20,
                borderTopRightRadius: 20,
                backgroundColor: c.mix(
                  content.appearance === 'create' && c.lightBackground === 'current'
                    ? '#fafaf8'
                    : 'rgba(250,250,248,.97)',
                  content.appearance === 'create' ? '#2d2e32' : 'rgba(45,46,50,.98)',
                ),
              },
            ]}
          />
          <SafeAreaView
            edges={[]}
            style={{
              flexShrink: 1,
              ...(content.half || content.heightRatio || content.fixedHeight !== undefined ? { flex: 1 } : {}),
              paddingTop: 8,
              paddingBottom: Math.max(20, insets.bottom + 12),
            }}
          >
            <View
              style={{
                width: 38,
                height: 4,
                borderRadius: 99,
                backgroundColor: c.mix('#d9d9d2', '#4d4d4d'),
                alignSelf: 'center',
                marginBottom: 12,
              }}
            />
            <View
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 8, marginHorizontal: 20, marginBottom: 18 }}
            >
              {content.onBack && (
                <Pressable
                  disabled={!dismissible}
                  accessibilityLabel="返回"
                  onPress={content.onBack}
                  style={{
                    width: 30,
                    height: 30,
                    marginLeft: -4,
                    marginRight: 2,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <ArrowLeft size={18} color={c.icon} />
                </Pressable>
              )}
              <View style={{ flex: 1, gap: 4, paddingTop: 2 }}>
                <Text numberOfLines={1} style={{ color: c.text, fontWeight: '700', fontSize: 18, lineHeight: 23.4 }}>
                  {content.title}
                </Text>
                {content.subtitle && (
                  <Text style={{ color: c.muted, fontSize: 13, lineHeight: 19 }}>{content.subtitle}</Text>
                )}
              </View>
              {content.headerActions && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {content.headerActions}
                  <View style={{ width: 1, height: 16, backgroundColor: c.line }} />
                </View>
              )}
              <Pressable
                disabled={!dismissible}
                accessibilityLabel="关闭"
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 15,
                  backgroundColor:
                    c.lightBackground === 'current'
                      ? 'transparent'
                      : c.mix(c.lightBackground === 'mist' ? '#f0f1f3' : '#0000000d', 'transparent'),
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
                onPress={() => dismiss()}
              >
                <X color={c.mix('#6d7074', '#b9bbbe')} size={16} />
              </Pressable>
            </View>
            <SheetActions.Provider value={true}>
              {!scroll ? (
                <View style={{ flex: 1, marginHorizontal: 20 }}>
                  {typeof content.children === 'function' ? content.children(dismiss) : content.children}
                </View>
              ) : virtualized ? (
                <VirtualContent contentStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}>
                  {typeof content.children === 'function' ? content.children(dismiss) : content.children}
                </VirtualContent>
              ) : (
                <ScrollView
                  keyboardShouldPersistTaps="handled"
                  style={{ flexShrink: 1 }}
                  contentContainerStyle={{ paddingHorizontal: 20, gap: 0 }}
                >
                  {typeof content.children === 'function' ? content.children(dismiss) : content.children}
                </ScrollView>
              )}
            </SheetActions.Provider>
          </SafeAreaView>
        </Animated.View>
      </Animated.View>
    </View>
  );
  return flow ? (
    body
  ) : (
    <Modal
      visible={present}
      hardwareAccelerated
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={() => dismiss()}
    >
      {body}
    </Modal>
  );
}
export function DocumentRow({
  document,
  onLongPress,
  selected,
  accessory,
}: {
  document: Document;
  onLongPress?(): void;
  selected?: boolean;
  accessory?: ReactNode;
}) {
  const c = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(`/document/${document.id}`)}
      onLongPress={onLongPress}
      style={{
        padding: 18,
        borderRadius: 16,
        borderWidth: 1,
        borderColor: selected ? c.accent : c.line,
        backgroundColor: selected ? c.soft : c.surface,
        gap: 8,
      }}
    >
      <View style={styles.row}>
        <Text numberOfLines={2} style={{ flex: 1, fontSize: 16, lineHeight: 24, fontWeight: '600', color: c.text }}>
          {document.title || '无标题笔记'}
        </Text>
        {accessory ?? <ChevronRight size={18} color={c.muted} />}
      </View>
      <Text numberOfLines={3} style={{ color: c.muted, lineHeight: 22 }}>
        {document.searchText.slice(document.title.length).trim() || '还没有正文内容'}
      </Text>
      <Text style={{ color: c.muted, fontSize: 12 }}>
        {dateLabel(document.updatedAt)}
        {document.pinned ? ' · 置顶' : ''}
        {document.tags.map((t) => `  #${t}`).join('')}
      </Text>
    </Pressable>
  );
}
export const styles = StyleSheet.create({
  header: { paddingHorizontal: 22, flexDirection: 'row', alignItems: 'center', gap: 8 },
  content: { paddingHorizontal: 22, paddingBottom: 108, gap: 14, width: '100%', maxWidth: 690, alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
});
