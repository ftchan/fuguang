import { Empty } from './components';
import { LibraryMark } from './Covers';
import { Pressable, View } from 'react-native';
import type { RecentBrowse } from '../storage/DocumentRepository';
import { Text } from './Typography';
import { FigmaIcon } from './FigmaIcon';
import { useTheme } from './theme';
import { relativeBrowseTime } from './dateLabels';

export function RecentBrowsing({
  libraries,
  entries,
  onClear,
  onOpen,
}: {
  libraries: { id: string; cover: string }[];
  entries: RecentBrowse[];
  onClear(): void;
  onOpen(entry: RecentBrowse): void;
}) {
  const c = useTheme();
  return (
    <View style={{ marginTop: 36 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <Text style={{ color: c.text, fontWeight: '700', fontSize: 16 }}>最近浏览</Text>
        {!!entries.length && (
          <Pressable accessibilityRole="button" accessibilityLabel="清除最近浏览" hitSlop={10} onPress={onClear}>
            <Text style={{ color: c.mix('#999b94', '#858585'), fontSize: 12 }}>清除</Text>
          </Pressable>
        )}
      </View>
      {entries.length ? (
        <View
          style={{
            borderRadius: 18,
            borderWidth: 1,
            borderColor: c.line,
            overflow: 'hidden',
            backgroundColor: c.mix('#ffffffd9', '#ffffff0e'),
          }}
        >
          {entries.map((entry, index) => (
            <Pressable
              key={`${entry.kind}:${entry.id}`}
              accessibilityRole="button"
              onPress={() => onOpen(entry)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 60,
                paddingVertical: 10,
                paddingHorizontal: 16,
                borderTopWidth: index ? 1 : 0,
                borderColor: c.line,
                backgroundColor: pressed ? c.mix('#00000008', '#ffffff0d') : 'transparent',
              })}
            >
              {entry.kind === 'library' ? (
                <LibraryMark id={entry.id} value={libraries.find((k) => k.id === entry.id)?.cover ?? ''} size={22} />
              ) : (
                <FigmaIcon
                  name={entry.presentation === 'memo' ? 'memo' : 'file'}
                  size={20}
                  color={c.mix('#55585d', '#c4c6c9')}
                />
              )}
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <Text numberOfLines={1} style={{ color: c.mix('#2a2c2f', '#e8e8e6'), fontSize: 14, fontWeight: '500' }}>
                  {entry.title ||
                    (entry.kind === 'document' && entry.presentation === 'memo' ? '无标题小记' : '无标题笔记')}
                </Text>
                <Text numberOfLines={1} style={{ color: c.mix('#9a9c96', '#8a8b8e'), fontSize: 11 }}>
                  {entry.kind === 'library'
                    ? `知识库 · ${entry.count} 篇笔记`
                    : entry.presentation === 'memo'
                      ? '小记'
                      : `${entry.library} · 笔记`}
                </Text>
              </View>
              <Text style={{ color: c.mix('#a6a8a2', '#8a8b8e'), fontSize: 11, flexShrink: 0 }}>
                {relativeBrowseTime(entry.viewedAt)}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Empty scene="clock" title="暂无最近浏览" detail="打开笔记或知识库后，会在这里留下记录。" />
      )}
    </View>
  );
}
