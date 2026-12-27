import { View } from 'react-native';
import { contextRatio, contextWindow, type Config, type Source, type Turn } from '../domain/chat';
import { Text } from './Typography';
import { useTheme } from './theme';

const count = (value?: number) => value == null ? '—' : value.toLocaleString('zh-CN');

export function ChatUsage({ config, turns, sources, compact }: { config: Config; turns: Turn[]; sources: Source[]; compact?: boolean }) {
  const c = useTheme();
  const last = turns.at(-1);
  if (!last) return null;
  // Keep the original request's window after a model switch. Older turns lack this field.
  const capacity = last.contextWindow === undefined ? contextWindow(config) : last.contextWindow;
  const ratio = contextRatio(last.input, capacity);
  const percent = ratio == null ? '—' : ratio > 0 && ratio < 0.0001 ? '<0.01%'
    : (ratio * 100).toLocaleString('zh-CN', { maximumFractionDigits: 2 }) + '%';
  const files = sources.filter(source => source.kind === 'file').length;
  const color = ratio != null && ratio > 0.95 ? c.danger
    : ratio != null && ratio > 0.8 ? c.mix('#AD5400', '#FFAC56') : c.muted;
  if (compact) return (
    <Text numberOfLines={1} style={{ color, fontSize: 12, fontVariant: ['tabular-nums'], includeFontPadding: false }}>
      {ratio == null ? '用量' : `上下文 ${percent}`}
    </Text>
  );
  return (
    <View style={{ gap: 20, paddingHorizontal: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, padding: 16,
        backgroundColor: c.field, borderRadius: 16 }}>
        <View style={{ flex: 1, gap: 5 }}>
          <Text style={{ color: c.text, fontWeight: '600', fontSize: 16 }}>上下文窗口</Text>
          <Text style={{ color: c.body, fontSize: 14, fontVariant: ['tabular-nums'] }}>
            {capacity == null ? '窗口大小未知' : `${count(last.input)} / ${count(capacity)} tokens`}
          </Text>
        </View>
        {ratio != null && <Text style={{ color, fontSize: 16, fontWeight: '500' }}>{percent}</Text>}
      </View>
      <View style={{ gap: 12, paddingHorizontal: 4 }}>
        <Text style={{ color: c.text, fontSize: 15, fontWeight: '600' }}>上次用量</Text>
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {(['input', 'output', 'tokens'] as const).map(key => (
            <View key={key} style={{ flexGrow: 1, flexBasis: 82, gap: 4 }}>
              <Text style={{ color: c.muted, fontSize: 13 }}>
                {{ input: '输入', output: '输出', tokens: '合计' }[key]}
              </Text>
              <Text style={{ color: c.text, fontSize: 16, fontWeight: '500', fontVariant: ['tabular-nums'] }}>
                {count(last[key])}
              </Text>
            </View>
          ))}
        </View>
        <Text style={{ color: c.muted, fontSize: 13, borderTopWidth: 1, borderColor: c.line, paddingTop: 14 }}>
          {turns.length} 轮对话　·　{sources.length - files} 项资料　·　{files} 个附件
        </Text>
      </View>
    </View>
  );
}
