import { useMemo, useState } from 'react';
import { View, Pressable } from 'react-native';
import { useQuery, useRepository } from '../storage/hooks';
import { Text } from './Typography';
import { useTheme } from './theme';
import { Button, Sheet } from './components';
import { Action } from './Mobile';

export type Filter = { tags: string[]; day?: number; oldest: boolean };
export function dayRange(day: number) {
  const end = new Date(day);
  end.setDate(end.getDate() + 1);
  return [day, end.getTime()] as const;
}
export function MemoFilter({
  value,
  mode,
  onClose,
  onApply,
}: {
  value: Filter;
  mode: number;
  onClose(): void;
  onApply(next: Filter): void;
}) {
  const repo = useRepository(),
    c = useTheme();
  const [draft, set] = useState(value),
    [month, move] = useState(new Date(value.day ?? Date.now()));
  const year = month.getFullYear(),
    m = month.getMonth(),
    offset = (new Date(year, m, 1).getDay() + 6) % 7;
  const meta = useQuery(
    async () => ({
      tags: await repo.memoTags(mode === 2, mode === 1),
      times: await repo.memoTimes({ archived: mode === 2, pendingTasks: mode === 1, tags: draft.tags }),
    }),
    [repo, mode, draft.tags],
  );
  const days = useMemo(() => new Set(meta.data?.times.map((t) => new Date(t).setHours(0, 0, 0, 0))), [meta.data]);
  const chip = (label: string, selected: boolean, press: () => void) => (
    <Pressable
      key={label}
      accessibilityState={{ selected }}
      onPress={press}
      style={{
        backgroundColor: selected ? c.soft : c.field,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 10,
      }}
    >
      <Text style={{ color: selected ? c.accent : c.body }}>{label}</Text>
    </Pressable>
  );
  return (
    <Sheet visible title="小记筛选" onClose={onClose}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Action name="arrow-left" label="上月" onPress={() => move(new Date(year, m - 1, 1))} />
        <Text style={{ color: c.text, fontSize: 17 }}>
          {year} 年 {m + 1} 月
        </Text>
        <Action name="arrow-right" label="下月" onPress={() => move(new Date(year, m + 1, 1))} />
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {Array.from('一二三四五六日').map((d) => (
          <Text key={d} style={{ width: '14.28%', textAlign: 'center', color: c.muted, lineHeight: 32 }}>
            {d}
          </Text>
        ))}
        {Array.from({ length: offset + new Date(year, m + 1, 0).getDate() }, (_, i) => {
          const n = i - offset + 1,
            day = new Date(year, m, n).getTime(),
            selected = day === draft.day;
          return (
            <Pressable
              key={i}
              disabled={n < 1}
              onPress={() => set({ ...draft, day: selected ? undefined : day })}
              style={{
                width: '14.28%',
                height: 40,
                alignItems: 'center',
                justifyContent: 'center',
                borderRadius: 12,
                backgroundColor: selected && n > 0 ? c.soft : 'transparent',
              }}
            >
              {n > 0 && (
                <>
                  <Text style={{ color: selected ? c.accent : c.text }}>{n}</Text>
                  {days.has(day) && (
                    <View
                      style={{
                        position: 'absolute',
                        bottom: 3,
                        width: 4,
                        height: 4,
                        borderRadius: 2,
                        backgroundColor: c.accent,
                      }}
                    />
                  )}
                </>
              )}
            </Pressable>
          );
        })}
      </View>
      {meta.error && <Button onPress={meta.refresh}>读取失败，重试</Button>}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 16 }}>
        {chip('全部标签', !draft.tags.length, () => set({ ...draft, tags: [] }))}
        {meta.data?.tags.map(({ tag }) =>
          chip('#' + tag, draft.tags.includes(tag), () =>
            set({
              ...draft,
              tags: draft.tags.includes(tag) ? draft.tags.filter((x) => x !== tag) : [...draft.tags, tag],
            }),
          ),
        )}
      </View>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16 }}>
        {chip('最新优先', !draft.oldest, () => set({ ...draft, oldest: false }))}
        {chip('最早优先', draft.oldest, () => set({ ...draft, oldest: true }))}
      </View>
      <Button primary onPress={() => onApply(draft)}>
        确定
      </Button>
      <Button onPress={() => set({ tags: [], oldest: false })}>重置</Button>
    </Sheet>
  );
}
