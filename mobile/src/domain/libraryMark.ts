import { libraryCover, parseLibraryCover } from './libraryCover';

export const defaultCover = libraryCover('#FFFFFF', undefined, 'icon-record');
export function resolveLibraryMark(id: string, value: string) {
  const { image, emoji } = parseLibraryCover(value);
  if (emoji) return { kind: 'emoji', emoji } as const;
  if (id === 'inbox' && (!image || image === 'icon-development')) return { kind: 'icon', image: 'inbox' } as const;
  return { kind: !image || image.startsWith('icon-') ? 'icon' : 'picture', image: image ?? 'icon-record' } as const;
}
