import { View, Image, Pressable } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { builtinCoverIds, libraryCover } from '../domain/libraryCover';
import { resolveLibraryMark } from '../domain/libraryMark';
import { useTheme } from './theme';
import { NotoEmoji } from './NotoEmoji';
import { names, photos } from './coverAssets';
import vectors from './cover-vectors.json';
import scenes from './ink-scenes.json';

export function LibraryMark({ id = '', value, size = 28 }: { id?: string; value: string; size?: number }) {
  const mark = resolveLibraryMark(id, value),
    c = useTheme();
  if (mark.kind === 'emoji') return <NotoEmoji id={mark.emoji} size={size} />;
  const image = mark.image;
  if (mark.kind === 'icon')
    return (
      <SvgXml
        xml={image === 'inbox' ? scenes.inbox : vectors[image as keyof typeof vectors]}
        width={size}
        height={size}
        color={c.text}
      />
    );
  return (
    <View style={{ width: size, height: size, borderRadius: Math.min(8, size / 5), overflow: 'hidden' }}>
      {image in photos ? (
        <Image source={photos[image as keyof typeof photos]} style={{ width: size, height: size }} resizeMode="cover" />
      ) : (
        <SvgXml
          xml={vectors[image as keyof typeof vectors]}
          width={size}
          height={size}
          preserveAspectRatio="xMidYMid slice"
        />
      )}
    </View>
  );
}

export function CoverGallery({
  value,
  id = '',
  icons,
  onChange,
}: {
  value: string;
  id?: string;
  icons: boolean;
  onChange(v: string): void;
}) {
  const c = useTheme(),
    current = resolveLibraryMark(id, value);
  const columns = icons ? 6 : 5;
  return (
    <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
      {builtinCoverIds
        .filter((key) => key.startsWith('icon-') === icons)
        .map((key) => {
          const next = libraryCover('#FFFFFF', undefined, key);
          const mark = resolveLibraryMark(id, next);
          const checked = current.kind !== 'emoji' && current.image === mark.image;
          return (
            <Pressable
              key={key}
              accessibilityRole="radio"
              accessibilityLabel={mark.image === 'inbox' ? '收件箱' : names[key]}
              accessibilityState={{ checked }}
              onPress={() => onChange(next)}
              style={({ pressed }) => ({
                width: `${100 / columns}%` as const,
                height: icons ? 46 : 56,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 8,
                borderWidth: 1.5,
                borderColor: checked ? c.accent : 'transparent',
                backgroundColor: pressed || checked ? c.field : 'transparent',
              })}
            >
              <LibraryMark value={next} id={id} size={icons ? 23 : 42} />
            </Pressable>
          );
        })}
    </View>
  );
}
