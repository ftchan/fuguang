import { SymbolIcon } from './Mobile';
const names = {
  home: ['books', 'books-fill'],
  memo: ['note-pencil', 'note-pencil-fill'],
  ai: ['sparkle', 'sparkle-fill'],
  user: ['user-circle', 'user-circle-fill'],
} as const;
export function TabIcon({
  name,
  color,
  size = 25,
  active = false,
}: {
  name: keyof typeof names;
  color: string;
  size?: number;
  active?: boolean;
  strokeWidth?: number;
}) {
  return <SymbolIcon name={names[name][Number(active)]} size={size} color={color} />;
}
