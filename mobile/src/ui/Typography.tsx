import { isLoaded } from 'expo-font';
import { forwardRef, type ElementRef } from 'react';
import { StyleSheet, Text as NativeText, TextInput as NativeTextInput, type TextProps, type TextInputProps } from 'react-native';

import { usePreferences } from './theme';

function useFace(weight?: string | number, content?: TextProps['children']) {
  const value = weight === 'bold' ? 700 : Number(weight) || 400;
  const source = usePreferences(state => state.fontPlan === 'source');
  const latin = source && (typeof content === 'number' || (typeof content === 'string' && /^[ -~]+$/.test(content)));
  const name = latin ? 'Inter' : (source ? 'Source' : 'Harmony') + (value <= 400 ? 'Regular' : value <= 500 ? 'Medium' : 'Bold');
  return isLoaded(name) ? { fontFamily: name, fontWeight: 'normal' as const } : {};
}

// Match CSS line boxes without Android's additional font ascent/descent padding.
// Font scaling remains enabled for system accessibility settings.
export function Text({ style, ...props }: TextProps) {
  const flat = StyleSheet.flatten(style);
  const face = useFace(flat?.fontWeight, props.children);
  // Native text has no CSS fallback stack. Keep input values and nested rich text intact.
  const text = props.children;
  const mixed = !flat?.fontFamily && face.fontFamily?.startsWith('Source') && isLoaded('Inter')
    && typeof text === 'string' && text.length < 1024 && /[a-zA-Z]/.test(text);
  const content = mixed ? text.split(/([A-Za-z][A-Za-z0-9_-]*)/).map((run, index) =>
    index % 2 ? <NativeText key={index} style={{ fontFamily: 'Inter' }}>{run}</NativeText> : run
  ) : text;
  return <NativeText {...props} style={[{ includeFontPadding: false, lineHeight: (flat?.fontSize ?? 14) * 1.2 }, style, flat?.fontFamily ? undefined : face]}>{content}</NativeText>;
}
export const TextInput = forwardRef<ElementRef<typeof NativeTextInput>, TextInputProps>(function TextInput({ style, ...props }, ref) {
  const flat = StyleSheet.flatten(style);
  const face = useFace(flat?.fontWeight);
  return <NativeTextInput ref={ref} {...props} style={[{ includeFontPadding: false }, style, flat?.fontFamily ? undefined : face]} />;
});
