import { yuque } from '@yumo/design-tokens/index.ts';
import { darkColor, lightColor, type LightBackground } from './lightBackground';
import { createContext, createElement, useContext, useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { useReducedMotion } from './motion';
import { create } from 'zustand';
import { Easing, useColorScheme } from 'react-native';

export type ThemeChoice = 'system' | 'light' | 'dark';
export interface AppearancePreferences {
  fontPlan: import('@yumo/design-tokens/fontPlans.ts').FontPlan;
  readerFont: 'small' | 'standard' | 'large';
  readerLine: 'compact' | 'comfortable' | 'loose';
  showRecent: boolean;
  coverTitle: boolean;
}
export const defaultAppearance: AppearancePreferences = {
  fontPlan: 'harmony',
  readerFont: 'standard',
  readerLine: 'comfortable',
  showRecent: true,
  coverTitle: true,
};
export const usePreferences = create<
  AppearancePreferences & {
    theme: ThemeChoice;
    lightBackground: LightBackground;
    name: string;
    setTheme(value: ThemeChoice): void;
    setName(value: string): void;
  }
>((set) => ({
  ...defaultAppearance,
  lightBackground: 'yuque',
  theme: 'system',
  name: '本地用户',
  setTheme: (theme) => set({ theme }),
  setName: (name) => set({ name }),
}));
const light = {
  ...yuque.light,
  background: '#FFFFFF',
  text: '#252522',
  icon: '#252522',
  body: '#454541',
  muted: '#797A77',
  line: '#ECECEA',
  field: '#F4F4F2',
  accent: '#127EE2',
  primaryFill: '#126BCE',
  danger: '#CD443A',
  soft: '#EAF4FF',
  nav: '#FFFFFF',
  navText: '#127EE2',
  navMuted: '#797A77',
};
export const palettes = { light, dark: { ...yuque.dark, primaryFill: '#126BCE', accent: '#69B6FF', navText: '#69B6FF', soft: '#203951' } };
const lightPalettes = { current: light, mist: light, paper: light, yuque: light };
type Theme = Record<keyof typeof palettes.light, string> & {
  dark: boolean;
  lightBackground: LightBackground;
  mix(light: string, dark: string): string;
};
const ThemeContext = createContext<Theme | null>(null);
const themeEase = Easing.bezier(0.25, 0.1, 0.25, 1);
export function useTheme() {
  const contextual = useContext(ThemeContext);
  const choice = usePreferences((s) => s.theme),
    variant = usePreferences((s) => s.lightBackground),
    system = useColorScheme();
  const dark = choice === 'dark' || (choice === 'system' && system === 'dark');
  return (
    contextual ?? {
      ...(dark ? palettes.dark : lightPalettes[variant]),
      dark,
      lightBackground: variant,
      mix: (light: string, night: string) => (dark ? darkColor(light, night) : lightColor(light, variant)),
    }
  );
}

// Interpolate the shared palette once for the whole app, including inactive pages.
export function ThemeProvider({ children }: PropsWithChildren) {
  const choice = usePreferences((s) => s.theme),
    variant = usePreferences((s) => s.lightBackground),
    system = useColorScheme(),
    reduced = useReducedMotion();
  const dark = choice === 'dark' || (choice === 'system' && system === 'dark');
  const target = dark ? palettes.dark : lightPalettes[variant];
  const [colors, setColors] = useState<Record<keyof typeof palettes.light, string>>(target);
  const current = useRef(colors);
  const [amount, setAmount] = useState(dark ? 1 : 0),
    currentAmount = useRef(amount);
  useEffect(() => {
    let frame = 0,
      cancelled = false;
    const from = { ...target, ...current.current },
      fromAmount = currentAmount.current,
      start = Date.now();
    if (
      (Object.keys(target) as (keyof typeof target)[]).every((key) =>
        colorChannels(from[key]).every((value, i) => value === colorChannels(target[key])[i]),
      )
    ) {
      current.current = target;
      setColors(target);
      return;
    }
    const tick = () => {
      if (cancelled) return;
      const elapsed = reduced ? 1 : Math.min(1, (Date.now() - start) / 300),
        progress = themeEase(elapsed);
      const nextAmount = fromAmount + ((dark ? 1 : 0) - fromAmount) * progress;
      currentAmount.current = nextAmount;
      setAmount(nextAmount);
      const next: Record<keyof typeof palettes.light, string> = { ...target };
      for (const key of Object.keys(target) as (keyof typeof target)[]) {
        const a = colorChannels(from[key]),
          b = colorChannels(target[key]);
        next[key] =
          `rgba(${[0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * progress)).join(',')},${a[3] + (b[3] - a[3]) * progress})`;
      }
      current.current = next;
      setColors(next);
      if (elapsed < 1) frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [dark, reduced, target]);
  return createElement(
    ThemeContext.Provider,
    {
      value: {
        ...colors,
        dark,
        lightBackground: variant,
        mix: (light: string, night: string) => blendColor(lightColor(light, variant), darkColor(light, night), amount),
      },
    },
    children,
  );
}
function colorChannels(color: string): number[] {
  if (color === 'transparent') return [0, 0, 0, 0];
  if (color.startsWith('#')) {
    let hex = color.slice(1);
    if (hex.length === 3 || hex.length === 4) hex = [...hex].map((char) => char + char).join('');
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
      hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
    ];
  }
  const values = color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return [values[0], values[1], values[2], values[3] ?? 1];
}

function blendColor(light: string, dark: string, amount: number) {
  if (amount <= 0) return light;
  if (amount >= 1) return dark;
  const a = colorChannels(light),
    b = colorChannels(dark);
  return `rgba(${[0, 1, 2].map((i) => Math.round(a[i] + (b[i] - a[i]) * amount)).join(',')},${a[3] + (b[3] - a[3]) * amount})`;
}
