import { useEffect, useState } from 'react';
import { PlugZap, Settings2, MinusCircle, Plus, CircleCheck, Circle } from 'lucide-react-native';
import { Switch } from './Settings';
import { View, Pressable } from 'react-native';
import { File } from 'expo-file-system';
import { getDocumentAsync } from 'expo-document-picker';
import { ask, modelList, withModels, type Source, type Config } from '../domain/chat';
import { readKey, saveConfig } from '../storage/chat';
import { useRepository, useQuery } from '../storage/hooks';
import { Text, TextInput } from './Typography';
import { useTheme } from './theme';
import { Button, Sheet, Field, perform } from './components';
import { Sections } from './Mobile';
import { notify } from './notices';

export function ChatAction({ test = false, disabled = false, onPress }: {
  test?: boolean; disabled?: boolean; onPress(): void;
}) {
  const c = useTheme();
  const Icon = test ? PlugZap : Settings2;
  return (
    <Pressable accessibilityRole="button" disabled={disabled} accessibilityState={{ disabled }} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
        gap: 8, minHeight: 46, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10,
        backgroundColor: c.field, opacity: disabled ? 0.45 : pressed ? 0.7 : 1 })}>
      <Icon size={18} color={c.text} />
      <Text style={{ color: c.text, fontSize: 15, fontWeight: '500', flexShrink: 1 }}>
        {test ? '测试连接' : '配置模型'}
      </Text>
    </Pressable>
  );
}

export function ChatSettings({
  config,
  onSave,
  close,
}: {
  config: Config;
  onSave(config: Config): void;
  close(): void;
}) {
  const repo = useRepository(),
    c = useTheme();
  const [names, setNames] = useState(() => modelList(config));
  const [selected, select] = useState(() => Math.max(0, names.indexOf(config.model)));
  const [draft, set] = useState(config),
    [key, secret] = useState(''),
    [busy, lock] = useState(false),
    [loaded, ready] = useState(false),
    [addressChanged, markAddressChanged] = useState(false),
    [status, show] = useState('');
  useEffect(() => {
    let active = true;
    readKey(config.endpoint)
      .then((v) => {
        if (active) {
          secret(v);
          ready(true);
        }
      })
      .catch(() => show('读取密钥失败，请重新打开设置'));
    return () => {
      active = false;
    };
  }, [config.endpoint]);
  function submit(test: boolean) {
    if (busy || !loaded) return;
    if (addressChanged && !key.trim()) {
      show('更换接口地址后，请重新输入该接口的密钥');
      return;
    }
    lock(true);
    show(test ? '正在测试连接…' : '正在保存…');
    perform(async () => {
      const controller = new AbortController(),
        timeout = setTimeout(() => controller.abort(), 30000);
      try {
        const next = withModels(draft, names, selected);
        if (test) {
          await ask(next, key, [], '请只回答 OK', [], controller.signal);
          show('连接成功');
        } else {
          onSave(await saveConfig(repo, next, key));
          close();
          notify('AI 设置已保存');
        }
      } catch (error) {
        show(controller.signal.aborted ? '连接超时' : String(error));
      } finally {
        clearTimeout(timeout);
        lock(false);
      }
    });
  }
  return (
    <Sheet visible title="AI 设置" onClose={close} dismissible={!busy}>
      <View style={{ gap: 12 }} pointerEvents={busy || !loaded ? 'none' : 'auto'}>
        <Text style={{ color: c.body }}>接口协议　OpenAI 兼容</Text>
        <Text style={{ color: c.muted }}>接口地址</Text>
        <Field
          value={draft.endpoint}
          placeholder="HTTPS 接口地址"
          onChangeText={(endpoint) => {
            markAddressChanged(true);
            secret('');
            set({ ...draft, endpoint });
          }}
        />
        <Text style={{ color: c.muted }}>API 密钥 · 仅保存在本机{addressChanged ? '，请重新输入' : '，留空清除'}</Text>
        <TextInput
          secureTextEntry
          editable={loaded}
          autoCapitalize="none"
          autoCorrect={false}
          placeholderTextColor={c.muted}
          style={{ color: c.text, backgroundColor: c.field, borderRadius: 10, paddingHorizontal: 14, minHeight: 46 }}
          value={key}
          placeholder="API 密钥"
          onChangeText={secret}
        />
        <Text style={{ color: c.muted }}>模型列表 · 选中项用于对话和测试</Text>
        <View style={{ gap: 6 }}>
          {names.map((name, index) => (
            <View key={index} style={{ flexDirection: 'row', alignItems: 'center', borderRadius: 10,
              backgroundColor: c.field }}>
              <Pressable accessibilityRole="radio" accessibilityLabel={name || '模型 ' + (index + 1)}
                accessibilityState={{ checked: selected === index }} onPress={() => select(index)}
                style={{ padding: 12 }}>
                {selected === index ? <CircleCheck size={20} color={c.accent} /> : <Circle size={20} color={c.muted} />}
              </Pressable>
              <TextInput value={name} accessibilityLabel={'模型名称 ' + (index + 1)}
                autoCapitalize="none" autoCorrect={false} placeholder="输入模型 ID" placeholderTextColor={c.muted}
                style={{ flex: 1, minHeight: 46, color: c.text, fontSize: 15 }}
                onChangeText={value => setNames(names.map((item, i) => i === index ? value : item))} />
              {names.length > 1 && <Pressable accessibilityRole="button" accessibilityLabel={'移除模型 ' + name}
                style={{ padding: 12 }} onPress={() => {
                  setNames(names.filter((_, i) => i !== index));
                  select(selected === index ? 0 : selected > index ? selected - 1 : selected);
                }}>
                <MinusCircle size={20} color={c.danger} />
              </Pressable>}
            </View>
          ))}
          <Pressable accessibilityRole="button" onPress={() => {
            select(names.length);
            setNames([...names, '']);
          }} style={{ flexDirection: 'row', gap: 6, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Plus size={18} color={c.accent} />
            <Text style={{ color: c.accent }}>添加模型</Text>
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: c.text }}>本地检索</Text>
          <Switch value={draft.local} onValueChange={(local) => set({ ...draft, local })} />
        </View>
        <Text style={{ color: c.muted, lineHeight: 20 }}>
          本地检索用于手动关联资料。发送时将问题、最近 12 轮问答和本次选择的资料提交到配置的接口。
        </Text>
        {!!status && <Text style={{ color: c.body }}>{status}</Text>}
        <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap' }}>
          <View style={{ flexGrow: 1, flexBasis: 125 }}>
            <ChatAction test disabled={!loaded || busy} onPress={() => submit(true)} />
          </View>
          <View style={{ flexGrow: 1, flexBasis: 108 }}>
            <Button primary disabled={!loaded || busy} onPress={() => submit(false)}>保存</Button>
          </View>
        </View>
      </View>
    </Sheet>
  );
}

export function Sources({
  value,
  local,
  close,
  onApply,
}: {
  value: Source[];
  local: boolean;
  close(): void;
  onApply(v: Source[]): void;
}) {
  const repo = useRepository(),
    c = useTheme();
  const [selected, set] = useState(value),
    [index, tab] = useState(0),
    [query, search] = useState(''),
    [limit, more] = useState(40);
  const results = useQuery<Source[]>(async () => {
    if (!local) return [];
    if (index === 0)
      return (await repo.libraries())
        .filter((k) => k.name.toLowerCase().includes(query.trim().toLowerCase()))
        .map((k) => ({ id: k.id, kind: 'library', name: k.name }));
    const kind = index === 1 ? 'note' : 'memo';
    return (await repo.summaries({ query, presentation: kind, limit })).map((d) => ({
      id: d.id,
      kind,
      name: d.title || d.searchText.slice(0, 42) || '无标题',
    }));
  }, [repo, index, query, local, limit]);
  const toggle = (item: Source) =>
    set((prev) => (prev.some((s) => s.id === item.id) ? prev.filter((s) => s.id !== item.id) : [...prev, item]));
  const pick = () =>
    perform(async () => {
      const result = await getDocumentAsync({ type: ['text/*', 'application/json'], copyToCacheDirectory: true });
      if (result.canceled) return;
      const file = new File(result.assets[0].uri);
      if (file.size > 80000) throw Error('请选择不超过 80 KB 的文本附件');
      toggle({ kind: 'file', id: file.uri, name: file.name, text: await file.text() });
    });
  return (
    <Sheet visible title="关联资料" onClose={close}>
      <View style={{ gap: 10 }}>
        {!!selected.length && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {selected.map((item) => (
              <Pressable key={item.id} onPress={() => toggle(item)}>
                <Text style={{ color: c.accent }}>{item.name} ×</Text>
              </Pressable>
            ))}
          </View>
        )}
        <Button primary onPress={() => onApply(selected)}>
          确定（{selected.length}）
        </Button>
        <Button onPress={pick}>添加文本附件</Button>
        {local ? (
          <>
            <Field value={query} placeholder="搜索知识库、笔记或小记" onChangeText={search} />
            <Sections labels={['知识库', '笔记', '小记']} index={index} onChange={tab} />
            {index === 0 && <Text style={{ color: c.muted }}>每个知识库关联最近更新的 20 篇笔记</Text>}
            {results.error && <Button onPress={results.refresh}>读取失败，重试</Button>}
            {results.data?.map((item) => (
              <Button key={item.id} onPress={() => toggle(item)}>
                {selected.some((s) => s.id === item.id) ? '✓ ' : ''}
                {item.name}
              </Button>
            ))}
            {index !== 0 && results.data?.length === limit && (
              <Button onPress={() => more(limit + 40)}>加载更多</Button>
            )}
          </>
        ) : (
          <Text style={{ color: c.muted }}>可在 AI 设置中开启本地检索</Text>
        )}
      </View>
    </Sheet>
  );
}
