import { useCallback, useEffect, useState } from 'react';
import { AppState, BackHandler, Keyboard, Platform, Pressable, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { createTabExit } from '../../domain/tabExit';
import { flushInlineDrafts } from '../../storage/memoDraft';
import { message } from '../../ui/components';
import { FeedbackBubble } from '../../ui/FeedbackBubble';
import { useTabsWithTriggers } from 'expo-router/ui';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SwipePage, TabSwipeFrame } from '../../ui/TabSwipe';
import { Text } from '../../ui/Typography';
import { TabIcon } from '../../ui/TabIcon';
import { useTheme } from '../../ui/theme';
import { useRepository } from '../../storage/hooks';
import { useMemoSelectionMode } from '../../ui/memoSelection';

const items = [
  { name: 'index', href: '/', label: '知识库', icon: 'home' },
  { name: 'memos', href: '/memos', label: '小记', icon: 'memo' },
  { name: 'ai', href: '/ai', label: 'AI 对话', icon: 'ai' },
  { name: 'profile', href: '/profile', label: '我的', icon: 'user' },
] as const;
const triggers = items.map(({ name, href }) => ({ type: 'internal' as const, name, href }));

function Navigation({ index, navigate }: { index: number; navigate(index: number): void }) {
  const c = useTheme(), insets = useSafeAreaInsets();
  const repo = useRepository();
  useEffect(() => {
    void repo.setPreference('lastTab', items[index].name);
  }, [index, repo]);
  const selecting = useMemoSelectionMode((s) => s.selecting);
  const [keyboardVisible, setKeyboardVisible] = useState(Keyboard.isVisible());
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hide = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);
  if (index === 1 && (selecting || keyboardVisible)) return null;
  return (
    <View style={{
      position: 'absolute', bottom: 0, left: 0, right: 0, minHeight: 60 + insets.bottom,
      paddingBottom: insets.bottom, backgroundColor: c.nav, flexDirection: 'row', alignItems: 'center',
      borderTopWidth: 1, borderColor: c.line, paddingHorizontal: 12,
    }}>
      {items.map((item, i) => {
        const active = index === i;
        return (
          <Pressable key={item.name} accessibilityRole="tab" accessibilityLabel={item.label}
            accessibilityState={{ selected: active }} onPress={() => navigate(i)}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 56, gap: 3 }}>
            <TabIcon name={item.icon} active={active} color={active ? c.navText : c.navMuted} />
            <Text style={{ fontSize: 12, lineHeight: 17, color: active ? c.navText : c.navMuted }}>
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function TabExitPrompt() {
  const c = useTheme();
  const [visible, setVisible] = useState(false);
  const selecting = useMemoSelectionMode(s => s.selecting);
  useFocusEffect(useCallback(() => {
    if (selecting) return;
    const guard = createTabExit({
      prompt: setVisible,
      save: flushInlineDrafts,
      exit: () => BackHandler.exitApp(),
      failed: message,
    });
    const back = BackHandler.addEventListener('hardwareBackPress', guard.back);
    const state = AppState.addEventListener('change', next => {
      if (next !== 'active') guard.reset();
    });
    const keyboard = Keyboard.addListener('keyboardDidShow', guard.reset);
    return () => {
      back.remove();
      state.remove();
      keyboard.remove();
      guard.reset();
    };
  }, [selecting]));
  if (!visible) return null;
  return (
    <FeedbackBubble>
      <Text accessibilityLiveRegion="polite" style={{ color: c.text, fontSize: 13, lineHeight: 19 }}>
        再按一次退出 APP
      </Text>
    </FeedbackBubble>
  );
}

export default function TabLayout() {
  const c = useTheme();
  const { state, descriptors, navigation, NavigationContent } = useTabsWithTriggers({
    triggers, activityEnabled: false, backBehavior: Platform.OS === 'android' ? 'none' : 'firstRoute',
  });
  const activeName = state.routes[state.index]?.name;
  const index = Math.max(0, items.findIndex((item) => item.name === activeName));
  // The router can start with a sparse route set (e.g. a deep link).
  // Preloading creates real, stable route keys without changing focus or history.
  useEffect(() => {
    for (const { name } of items) {
      if (!state.routes.some((route) => route.name === name)) navigation.preload(name);
    }
  }, [navigation, state.routes]);
  const navigate = useCallback((next: number) => {
    if (items[next] && items[next].name !== activeName) navigation.jumpTo(items[next].name);
  }, [activeName, navigation]);
  return (
    <NavigationContent>
      <View style={{ flex: 1, backgroundColor: c.background }}>
        <TabSwipeFrame index={index} navigate={navigate}>
          {items.map((item, i) => {
            const route = state.routes.find((r) => r.name === item.name);
            if (!route) return null;
            return (
              <SwipePage key={route.key} index={i} active={i === index}>
                {descriptors[route.key].render()}
              </SwipePage>
            );
          })}
        </TabSwipeFrame>
        <Navigation index={index} navigate={navigate} />
        {Platform.OS === 'android' && <TabExitPrompt key={activeName} />}
      </View>
    </NavigationContent>
  );
}
