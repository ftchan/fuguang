import { notify } from '../../ui/notices';
import { SettingsChoice } from '../../ui/Settings';
import { InkIllustration } from '../../ui/InkIllustration';
import { useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, ScrollView, View } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ask, defaults, efforts, modelList, contextWindow, type Chat, type Source, type Config } from '../../domain/chat';
import { readKey, resolveSources } from '../../storage/chat';
import { useRepository } from '../../storage/hooks';
import { Action, SymbolIcon } from '../../ui/Mobile';
import { Text, TextInput } from '../../ui/Typography';
import { SendButton, Sheet, perform } from '../../ui/components';
import { ChatUsage } from '../../ui/ChatUsage';
import { ChatAction, ChatSettings, Sources } from '../../ui/ChatSheets';
import { Brain, ChevronDown, Cpu } from 'lucide-react-native';
import { useTheme } from '../../ui/theme';
import { useKeyboardDock } from '../../ui/useKeyboardDock';

function modelLabel(model: string) {
  if (model === 'deepseek-v4-flash') return 'DeepSeek V4 Flash';
  if (model === 'deepseek-v4-pro') return 'DeepSeek V4 Pro';
  return model;
}

const prompts = [
  ['books', '总结知识库', '帮我总结当前知识库的主要内容'],
  ['clock-counter-clockwise', '最近更新', '查找我最近更新的 5 篇笔记并列出要点'],
  ['note-pencil', '回顾本周', '回顾我最近一周记录的小记，提炼待办与灵感'],
] as const;
export default function AI() {
  const input = useRef<React.ElementRef<typeof TextInput>>(null);
  const c = useTheme(),
    repo = useRepository(),
    insets = useSafeAreaInsets(),
    dock = useKeyboardDock();
  const [config, configure] = useState<Config>(defaults),
    [history, setHistory] = useState<Chat[]>([]),
    [ready, enable] = useState(false);
  const [panel, open] = useState(''),
    [id, select] = useState(''),
    [text, write] = useState(''),
    [busy, setBusy] = useState(false);
  const [sources, attach] = useState<Source[]>([]),
    [error, fail] = useState('');
  const request = useRef<AbortController | null>(null),
    scroll = useRef<React.ElementRef<typeof ScrollView>>(null);
  const chat = history.find((x) => x.id === id);
  const [historyNotice, setHistoryNotice] = useState('');
  useEffect(() => {
    if (!historyNotice) return;
    if (panel !== 'history') { setHistoryNotice(''); return; }
    const timer = setTimeout(() => setHistoryNotice(''), 2400);
    return () => clearTimeout(timer);
  }, [panel, historyNotice]);
  const close = () => open('');
  useEffect(() => {
    let active = true;
    Promise.all([repo.preference('mobile.ai.config', defaults), repo.preference<Chat[]>('mobile.ai.chats', [])])
      .then(([config, items]) => {
        if (active) {
          configure({ ...config, models: modelList(config) });
          setHistory(items);
          enable(true);
        }
      })
      .catch((e) => fail(String(e)));
    return () => {
      active = false;
      request.current?.abort();
    };
  }, [repo]);
  function switchChat(next = '') {
    select(next);
    write('');
    attach([]);
    fail('');
    close();
  }
  async function persist(items: Chat[]) {
    await repo.setPreference('mobile.ai.chats', items);
    setHistory(items);
  }
  function update(next: Config) {
    perform(async () => {
      await repo.setPreference('mobile.ai.config', next);
      configure(next);
      close();
    });
  }
  function send() {
    if (request.current || !text.trim() || !ready) return;
    Keyboard.dismiss();
    const controller = new AbortController();
    request.current = controller;
    const timeout = setTimeout(() => controller.abort(), 120000);
    fail('');
    setBusy(true);
    perform(async () => {
      try {
        const key = await readKey(config.endpoint);
        if (!key) {
          open('settings');
          fail('请先保存 API 密钥');
          return;
        }
        const question = text.trim(),
          materials = await resolveSources(repo, sources);
        const result = await ask(config, key, chat?.turns ?? [], question, materials, controller.signal);
        if (controller.signal.aborted) return;
        const next: Chat = {
          id: chat?.id ?? randomUUID(),
          title: chat?.title ?? question.slice(0, 32),
          pinned: !!chat?.pinned,
          turns: [...(chat?.turns ?? []), { question, ...result, contextWindow: contextWindow(config), labels: sources.map((x) => x.name) }],
        };
        await persist([next, ...history.filter((x) => x.id !== id)]);
        switchChat(next.id);
      } catch (e) {
        fail(controller.signal.aborted ? '已停止或请求超时，问题已保留' : String(e));
      } finally {
        clearTimeout(timeout);
        request.current = null;
        setBusy(false);
      }
    });
  }
  const bottom = dock.visible ? dock.inset + 8 : insets.bottom + 76;
  const disabled = !ready || busy;
  const chip = { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 11,
    backgroundColor: c.field, paddingHorizontal: 10, minHeight: 34 } as const;
  return (
    <View
      ref={dock.ref}
      onLayout={dock.onLayout}
      style={{ flex: 1, paddingTop: insets.top, paddingHorizontal: 18, backgroundColor: c.background }}
    >
      <View
        pointerEvents={disabled ? 'none' : 'auto'}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 60, marginHorizontal: -6 }}
      >
        <Action name="list" label="会话列表" onPress={() => open('history')} />
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 22, fontWeight: '600', color: c.text }}>
          {chat?.title ?? 'AI 对话'}
        </Text>
        <Action name="note-pencil" label="新建对话" onPress={() => switchChat()} />
        <Action name="gear-six" label="AI 设置" onPress={() => open('settings')} />
      </View>
      <ScrollView
        ref={scroll}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => {
          if (chat) scroll.current?.scrollToEnd({ animated: false });
        }}
        contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 4, paddingBottom: 16 }}
      >
        {!chat && !dock.visible && (
          <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', paddingBottom: 35 }}>
            <InkIllustration scene="ai" />
            <Text style={{ fontSize: 22, fontWeight: '600', color: c.text, marginVertical: 24 }}>
              想了解笔记里的什么？
            </Text>
            {prompts.map(([name, label, question]) => (
              <Pressable
                key={name}
                disabled={disabled}
                onPress={() => {
                  write(question);
                  input.current?.focus();
                }}
                style={{ width: 218, minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 13 }}
              >
                <SymbolIcon name={name} size={21} />
                <Text style={{ flex: 1, fontSize: 16, color: c.text }}>{label}</Text>
                <SymbolIcon name="arrow-right" size={19} color={c.muted} />
              </Pressable>
            ))}
          </View>
        )}
        {chat?.turns.map((turn, i) => (
          <View key={i} style={{ gap: 16, paddingVertical: 12 }}>
            <View
              style={{
                alignSelf: 'flex-end',
                maxWidth: '90%',
                backgroundColor: c.field,
                padding: 14,
                borderRadius: 16,
              }}
            >
              <Text selectable style={{ fontSize: 16, lineHeight: 24, color: c.text }}>
                {turn.question}
              </Text>
              {!!turn.labels.length && <Text style={{ color: c.muted, marginTop: 6 }}>{turn.labels.join(' · ')}</Text>}
            </View>
            <Text selectable style={{ fontSize: 16, lineHeight: 26, color: c.body }}>
              {turn.answer}
            </Text>
          </View>
        ))}
      </ScrollView>
      {!!error && <Text style={{ color: c.danger, paddingBottom: 8 }}>{error}</Text>}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={'模型，' + modelLabel(config.model)}
          disabled={disabled} onPress={() => open('models')}
          style={({ pressed }) => ({ flexShrink: 1, minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
          <View style={chip}>
            <Cpu size={16} color={c.body} />
            <Text numberOfLines={1} style={{ flexShrink: 1, color: c.text, fontSize: 13 }}>{modelLabel(config.model)}</Text>
            <ChevronDown size={14} color={c.muted} />
          </View>
        </Pressable>
        {config.model.startsWith('deepseek-v4-') && (
          <Pressable accessibilityRole="button" accessibilityLabel={'思考强度，' + efforts[config.effort]}
            disabled={disabled} onPress={() => open('effort')}
            style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <View style={chip}>
              <Brain size={16} color={c.body} />
              <Text style={{ color: c.text, fontSize: 13 }}>思考 · {efforts[config.effort]}</Text>
              <ChevronDown size={14} color={c.muted} />
            </View>
          </Pressable>
        )}
      </View>
      <View
        style={{
          marginBottom: bottom,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: c.line,
          padding: 12,
          backgroundColor: c.field,
        }}
      >
        {!!sources.length && (
          <Pressable onPress={() => open('sources')} disabled={disabled}>
            <Text numberOfLines={1} style={{ color: c.accent }}>
              已关联 {sources.length} 项 · {sources.map((x) => x.name).join('、')}
            </Text>
          </Pressable>
        )}
        <TextInput
          ref={input}
          multiline
          editable={!disabled}
          value={text}
          onChangeText={write}
          placeholder={busy ? '正在思考…' : '输入问题…'}
          placeholderTextColor={c.muted}
          style={{ minHeight: 60, maxHeight: 125, color: c.text, fontSize: 16, padding: 6, textAlignVertical: 'top' }}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View
            pointerEvents={disabled ? 'none' : 'auto'}
            style={{ flex: 1, flexDirection: 'row', gap: 4, alignItems: 'center' }}
          >
            <Action name="plus" label="关联资料" onPress={() => open('sources')} />
            {!!chat?.turns.length && (
              <Pressable
                accessibilityHint="查看用量与上下文详情"
                accessibilityRole="button"
                onPress={() => open('usage')}
                style={({ pressed }) => ({ marginLeft: 'auto', flexShrink: 1, minWidth: 44, minHeight: 44,
                  alignItems: 'flex-end', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
              >
                <ChatUsage compact config={config} turns={chat.turns} sources={sources} />
              </Pressable>
            )}
          </View>
          <SendButton label={busy ? '停止' : '发送'} stop={busy}
            disabled={!busy && (!text.trim() || !ready)}
            onPress={() => (busy ? request.current?.abort() : send())} />
        </View>
      </View>
      {panel === 'settings' && (
        <ChatSettings
          config={config}
          onSave={(next) => {
            configure(next);
            fail('');
            if (!next.local) attach((s) => s.filter((x) => x.kind === 'file'));
          }}
          close={close}
        />
      )}
      {panel === 'sources' && (
        <Sources
          local={config.local}
          value={sources}
          close={close}
          onApply={(items) => {
            attach(items);
            close();
          }}
        />
      )}
      <Sheet visible={panel === 'models'} title="模型选择" onClose={close}>
        {modelList(config).map((model) => (
          <SettingsChoice key={model} title={modelLabel(model)} selected={model === config.model}
            onPress={() => update({ ...config, model })} />
        ))}
        <ChatAction onPress={() => open('settings')} />
      </Sheet>
      <Sheet visible={panel === 'effort'} title="思考强度" onClose={close}>
        {efforts.map((label, effort) => (
          <SettingsChoice key={label} title={label} selected={config.effort === effort}
            onPress={() => update({ ...config, effort })} />
        ))}
      </Sheet>
      <Sheet visible={panel === 'usage'} title="用量与上下文" onClose={close}>
        <ChatUsage config={config} turns={chat?.turns ?? []} sources={sources} />
      </Sheet>
      <Sheet visible={panel === 'history'} title="会话列表" onClose={close}>
        {!!historyNotice && <Text accessibilityLiveRegion="polite" style={{ color: c.text, padding: 10,
          borderRadius: 10, backgroundColor: c.field }}>{historyNotice}</Text>}
        {!history.length && <Text style={{ color: c.muted }}>暂无对话</Text>}
        {[...history]
          .sort((a, b) => Number(b.pinned) - Number(a.pinned))
          .map((item) => (
            <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Pressable onPress={() => switchChat(item.id)} style={{ flex: 1, paddingVertical: 16 }}>
                <Text numberOfLines={1} style={{ fontSize: 16, color: c.text }}>
                  {item.pinned ? '置顶 · ' : ''}
                  {item.title}
                </Text>
              </Pressable>
              <Action
                name="dots-three"
                label="会话操作"
                onPress={() =>
                  Alert.alert(item.title, undefined, [
                    {
                      text: item.pinned ? '取消置顶' : '置顶',
                      onPress: () =>
                        perform(async () => {
                          await persist(history.map((h) => (h.id === item.id ? { ...h, pinned: !h.pinned } : h)));
                          setHistoryNotice(item.pinned ? '已取消置顶' : '对话已置顶');
                        }),
                    },
                    {
                      text: '删除对话',
                      onPress: () =>
                        Alert.alert('删除这段对话？', '删除后无法恢复。', [
                          { text: '取消' },
                          {
                            text: '删除',
                            style: 'destructive',
                            onPress: () =>
                              perform(async () => {
                                await persist(history.filter((h) => h.id !== item.id));
                                if (id === item.id) {
                                  switchChat();
                                  notify('对话已删除');
                                } else setHistoryNotice('对话已删除');
                              }),
                          },
                        ]),
                    },
                    { text: '取消' },
                  ])
                }
              />
            </View>
          ))}
      </Sheet>
    </View>
  );
}
