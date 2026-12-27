import '../storage/sharedRuntime.native';
import '../../global.css';
import { HeroUINativeProvider } from 'heroui-native';
import { normalizeLightBackground } from '../ui/lightBackground';
import { SyncFeedbackHost } from '../ui/SyncFeedback';
import { appFonts } from '../ui/appFonts';
import { useFonts } from 'expo-font';
import { router, usePathname, ThemeProvider as NavigationThemeProvider, DarkTheme, DefaultTheme } from 'expo-router';
import { Stack } from 'expo-router/js-stack';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { stackSlide, pageInterpolator, useReducedMotion } from '../ui/motion';
import { autoSyncIfEnabled } from '../sync/SyncService';
import { BackupService } from '../storage/BackupService';
import { Button, Empty } from '../ui/components';
import { message } from '../ui/components';
import { AppState, View } from 'react-native';
import { SQLiteProvider } from 'expo-sqlite';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { initializeDatabase } from '../storage/database';
import { useEffect, useRef, useState } from 'react';
import { useRepository } from '../storage/hooks';
import { defaultAppearance, ThemeProvider, usePreferences, useTheme } from '../ui/theme';
import { defaultEditorPreferences, useEditorPreferences } from '../ui/preferences';
import { useLibraryDisplay } from '../ui/Libraries';
import { GlassProvider } from '../ui/Glass';
import { NoticeHost } from '../ui/notices';
import { StatusBar } from 'expo-status-bar';

function AppStack() {
  const [fontsLoaded, fontError] = useFonts(appFonts);
  useEffect(() => {
    if (fontError) console.error('离线字体加载失败', fontError.message);
  }, [fontError]);
  const repo = useRepository(),
    c = useTheme(),
    reduced = useReducedMotion();
  const pathname = usePathname(),
    currentPath = useRef(pathname);
  currentPath.current = pathname;
  useEffect(() => {
    const service = new BackupService(repo);
    let running = false;
    const foreground = () => {
      if (running) return;
      running = true;
      void (async () => {
        try {
          await service.dailyIfEnabled();
        } catch (error) {
          await repo.setPreference('backupError', String(error)).catch(() => {});
        }
        try {
          if (!currentPath.current.startsWith('/document/')) await autoSyncIfEnabled(repo);
        } catch {
          /* The sync service persists a visible failure; keep offline use available. */
        }
      })().finally(() => {
        running = false;
      });
    };
    foreground();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') foreground();
    });
    return () => sub.remove();
  }, [repo]);
  const [bootError, setBootError] = useState(''),
    [bootVersion, setBootVersion] = useState(0);
  const [ready, setReady] = useState(false),
    startPath = useRef('/'),
    started = useRef(false);
  useEffect(() => {
    void Promise.all([
      repo.preference('theme', 'system'),
      repo.preference('name', '本地用户'),
      repo.preference('appearance', defaultAppearance),
      repo.preference('libraryDisplay', useLibraryDisplay.getState()),
      repo.preference('editorPreferences', defaultEditorPreferences),
      repo.preference('lastLocation', '/'),
      repo.preference('lightBackground', 'current'),
    ])
      .then(([theme, name, appearance, libraryDisplay, editorPreferences, lastLocation, lightBackground]) => {
        useEditorPreferences.setState({ ...defaultEditorPreferences, ...editorPreferences });
        useLibraryDisplay.setState({ sort: libraryDisplay.sort ?? 'updated' });
        void repo.setPreference('lightBackground', 'yuque');
        usePreferences.setState({
          ...defaultAppearance,
          ...appearance,
          fontPlan: appearance.fontPlan === 'source' ? 'source' : 'harmony',
          lightBackground: normalizeLightBackground(lightBackground),
          theme: theme as 'system' | 'light' | 'dark',
          name,
        });
        startPath.current =
          editorPreferences.startPage === 'memos'
            ? '/memos'
            : editorPreferences.startPage === 'last'
              ? lastLocation
              : '/';
        setReady(true);
      })
      .catch((error) => setBootError(String(error)));
  }, [repo, bootVersion]);
  useEffect(() => {
    if (!ready) return;
    if (!started.current) {
      started.current = true;
      if (pathname === '/' && startPath.current !== '/') {
        router.replace(startPath.current as '/');
        return;
      }
    }
    void repo.setPreference('lastLocation', pathname).catch((error) => console.warn('保存上次页面失败', error));
  }, [ready, pathname, repo]);
  if (bootError)
    return (
      <View style={{ flex: 1, backgroundColor: c.background, justifyContent: 'center' }}>
        <Empty
          title="读取本地偏好失败"
          detail={bootError}
          action={
            <Button
              onPress={() => {
                setBootError('');
                setBootVersion((v) => v + 1);
              }}
            >
              重试
            </Button>
          }
        />
      </View>
    );
  if (!ready || (!fontsLoaded && !fontError)) return null;
  const navigationBase = c.dark ? DarkTheme : DefaultTheme;
  const navigationTheme = {
    ...navigationBase,
    colors: {
      ...navigationBase.colors,
      background: c.background,
      card: c.background,
      text: c.text,
      border: c.line,
      primary: c.accent,
    },
  };
  return (
    <NavigationThemeProvider value={navigationTheme}>
      <View style={{ flex: 1, backgroundColor: c.background, overflow: 'hidden' }}>
        <StatusBar style={c.dark ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerShown: false,
            cardStyle: { backgroundColor: c.background },
            animation: reduced ? 'none' : 'slide_from_right',
            gestureEnabled: !reduced,
            cardOverlayEnabled: true,
            cardShadowEnabled: false,
            detachPreviousScreen: false,
            cardStyleInterpolator: pageInterpolator,
            transitionSpec: reduced ? undefined : { open: stackSlide, close: stackSlide },
          }}
        />
      </View>
    </NavigationThemeProvider>
  );
}

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <HeroUINativeProvider config={{ devInfo: { stylingPrinciples: false } }}>
          <SQLiteProvider databaseName="shiye.db" onInit={initializeDatabase}>
            <ThemeProvider>
              <GlassProvider>
                <AppStack />
              </GlassProvider>
              <NoticeHost />
              <SyncFeedbackHost />
            </ThemeProvider>
          </SQLiteProvider>
        </HeroUINativeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
