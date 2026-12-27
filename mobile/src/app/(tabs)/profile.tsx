import { useState } from 'react';
import { View, Pressable } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useRepository } from '../../storage/hooks';
import { Text } from '../../ui/Typography';
import { useTheme, usePreferences } from '../../ui/theme';
import { Avatar, defaultTone } from '../../ui/Materials';
import { SymbolIcon } from '../../ui/Mobile';
import { Page, Sheet, Button, Empty } from '../../ui/components';

const rows = [
  ['cloud', '同步状态', '/settings/sync'],
  ['moon', '外观与主题', '/appearance'],
  ['hard-drives', '导出与备份', 'data'],
  ['trash', '回收站', '/trash'],
  ['gear-six', '通用', '/settings/preferences'],
  ['question', '帮助与反馈', '/settings/help'],
  ['info', '关于浮光笔记', '/settings/about'],
] as const;
export default function Profile() {
  const repo = useRepository(),
    c = useTheme(),
    prefs = usePreferences();
  const [panel, show] = useState('');
  const { data, error, refresh } = useQuery(async () => {
    const [activity, account, sync, words, memos, libs, trash, deleted] = await Promise.all([
      repo.activity(),
      repo.preference('account', { tone: defaultTone, emoji: '' }),
      repo.selectedSync(),
      repo.wordCount(),
      repo.count({ presentation: 'memo' }),
      repo.libraries(),
      repo.count({ trash: true }),
      repo.libraries(true),
    ]);
    const days = new Map<number, number>();
    for (const item of activity) {
      const key = new Date(item.created_at).setHours(0, 0, 0, 0);
      days.set(key, (days.get(key) ?? 0) + 1);
    }
    return { days, account, sync, words, memos, libs, trash: trash + deleted.length };
  }, [repo], true);
  const colors = [c.field, c.soft, c.mix('#8FC9FF', '#2E649B'), c.accent];
  const summary = [
    data?.sync?.toUpperCase(),
    { light: '浅色', dark: '深色', system: '跟随系统' }[prefs.theme],
    '',
    data?.trash ? data.trash + ' 项' : '',
    '',
    '',
    '1.0.0',
  ];
  return (
    <Page title="我的" contentStyle={{ gap: 0 }}>
      {error && <Empty title="读取失败" detail={error} action={<Button onPress={refresh}>重试</Button>} />}
      <Pressable
        onPress={() => router.push('/account')}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 16,
          paddingTop: 10,
          paddingBottom: 12,
        }}
      >
        <Avatar tone={data?.account.tone} emoji={data?.account.emoji} name={prefs.name} size={52} />
        <View style={{ flex: 1, gap: 4 }}>
          <Text numberOfLines={1} style={{ fontSize: 20, lineHeight: 29, color: c.text, fontWeight: '600' }}>
            {prefs.name}
          </Text>
          <Text style={{ fontSize: 14, lineHeight: 20, color: c.muted }}>已记录 {data?.days.size ?? 0} 天</Text>
        </View>
        <SymbolIcon name="caret-right" size={19} color={c.muted} />
      </Pressable>
      <Pressable onPress={() => show('stats')} style={{ paddingTop: 20, paddingBottom: 20 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <Text style={{ fontSize: 17, lineHeight: 25, fontWeight: '600', color: c.text }}>写作活跃度</Text>
          <Text style={{ fontSize: 14, color: c.muted }}>近四周</Text>
        </View>
        {[0, 1].map((row) => (
          <View key={row} style={{ flexDirection: 'row', gap: 5, marginBottom: 5 }}>
            {Array.from({ length: 14 }, (_, i) => {
              const date = new Date();
              date.setDate(date.getDate() + 14 * row + i - 27);
              const n = data?.days.get(date.setHours(0, 0, 0, 0)) ?? 0;
              return (
                <View
                  key={i}
                  accessibilityLabel={date.toLocaleDateString() + ' 保存 ' + n + ' 次'}
                  style={{
                    flex: 1,
                    aspectRatio: 1,
                    borderRadius: 4,
                    backgroundColor: colors[n > 5 ? 3 : n > 2 ? 2 : n ? 1 : 0],
                  }}
                />
              );
            })}
          </View>
        ))}
      </Pressable>
      {rows.map(([icon, label, path], i) => (
        <Pressable
          key={path}
          onPress={() => (path === 'data' ? show(path) : router.push(path))}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            gap: 14,
            borderRadius: 10,
            backgroundColor: pressed ? c.field : 'transparent',
          })}
        >
          <SymbolIcon name={icon} size={20} color={c.body} />
          <View
            style={{
              minHeight: 51,
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 10,

            }}
          >
            <Text style={{ flex: 1, fontSize: 16, color: c.text }}>{label}</Text>
            <Text style={{ color: c.muted }}>{summary[i]}</Text>
            <SymbolIcon name="caret-right" size={16} color={c.muted} />
          </View>
        </Pressable>
      ))}
      <Sheet visible={panel === 'stats'} onClose={() => show('')} title="写作活跃度">
        <Text style={{ lineHeight: 32, color: c.body }}>
          总字数　{data?.words ?? 0}
          {'\n'}知识库　{data?.libs.length ?? 0}
          {'\n'}小记　{data?.memos ?? 0}
          {'\n'}记录天数　{data?.days.size ?? 0}
        </Text>
      </Sheet>
      <Sheet visible={panel === 'data'} onClose={() => show('')} title="导出与备份">
        {(dismiss) => (
          <>
            <Button
              onPress={() =>
                dismiss(() => {
                  show('');
                  router.push('/settings/transfer');
                })
              }
            >
              导入与导出
            </Button>
            <Button
              onPress={() =>
                dismiss(() => {
                  show('');
                  router.push('/settings/backup');
                })
              }
            >
              备份与恢复
            </Button>
          </>
        )}
      </Sheet>
    </Page>
  );
}
