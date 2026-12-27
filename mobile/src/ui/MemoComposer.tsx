import { notify } from './notices';
import { withoutEmptyTaskTail } from '../domain/memo';
import { memoDraftStore, registerInlineDraft, type MemoDraft } from '../storage/memoDraft';
import { handleKnowledgeMessage } from '../editor/knowledgeBridge';
import { addMemoTags, ignoredMemoBodyTags, savedMemoTags } from '../domain/memoTags';
import { MemoTagEditor } from './MemoTagEditor';
import { useKeyboardDock } from './useKeyboardDock';
import { beginEditing } from '../editor/editingActivity';
import { Text } from './Typography';
import { FloatingMemo } from './FloatingMemo';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ElementRef } from 'react';
import {
  AppState,
  Animated,
  Dimensions,
  Keyboard,
  Image,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput as NativeTextInput,
  View,
} from 'react-native';
import { RichText, TenTapStartKit, useBridgeState, useEditorBridge } from '@10play/tentap-editor';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { canEdit, emptyContent, extractText, type ContentNode, type Document } from '../domain/document';
import { useRepository } from '../storage/hooks';
import { notifyDataChanged } from '../storage/changes';
import { AssetRepository } from '../storage/AssetRepository';
import { EditorAdapter } from '../editor/EditorAdapter';
import { ShiyeBridge, type ShiyeEditorInstance } from '../editor/bridge';
import { usePreferences } from './theme';
import { editorHtml } from '../editor/generated/editorHtml';
import { router } from 'expo-router';
import { Button, SendButton, Sheet, perform, type SheetDismiss } from './components';
import { FigmaIcon } from './FigmaIcon';
import { useTheme } from './theme';
import { useEditorPreferences } from './preferences';

type Props = {
  inline?: boolean;
  listening?: boolean;
  task?: boolean;
  visible: boolean;
  document?: Document;
  targetBlock?: string;
  onClose(): void;
  onSaved?(): void;
};
function imageIds(node: ContentNode): string[] {
  return [
    ...(typeof node.attrs?.assetId === 'string' ? [node.attrs.assetId] : []),
    ...(node.content ?? []).flatMap(imageIds),
  ];
}
export const InlineMemo = memo(function InlineMemo({ shown, focused, task, onSaved }: {
  shown: boolean; focused: boolean; task: boolean; onSaved(): void;
}) {
  const [session, reset] = useState(0);
  return (
    <View pointerEvents={shown && focused ? 'box-none' : 'none'} accessibilityElementsHidden={!shown || !focused}
      importantForAccessibility={shown && focused ? 'auto' : 'no-hide-descendants'}
      style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, opacity: shown ? 1 : 0 }}>
      <MemoComposer key={session} visible inline listening={shown && focused} task={task}
        onClose={() => reset((n) => n + 1)} onSaved={onSaved} />
    </View>
  );
});

export function MemoComposer(props: Props) {
  return props.visible ? <LoadMemo key={props.document?.id ?? 'new'} {...props} /> : null;
}
function LoadMemo(props: Props) {
  const repo = useRepository();
  const [loaded, set] = useState<{ draft?: MemoDraft; assets: Record<string, string> }>(),
    [failure, fail] = useState('');
  useEffect(() => {
    let active = true;
    void (async () => {
      const draft = props.document ? undefined : await memoDraftStore(repo, !!props.task).read();
      const payload = props.document?.content.payload ?? draft?.payload;
      const assets = await new AssetRepository(repo.db).resolve(payload ? imageIds(payload) : []);
      if (active) set({ draft, assets });
    })().catch((e) => {
      if (active) fail(String(e));
    });
    return () => {
      active = false;
    };
  }, [repo, props.document, props.task]);
  if (props.inline && !loaded) {
    if (!failure) return null;
    return <View style={{ position: 'absolute', bottom: 100, alignSelf: 'center' }}>
      <Button onPress={props.onClose}>读取草稿失败，点击重试</Button>
    </View>;
  }
  if (failure)
    return (
      <Sheet visible title="读取草稿失败" onClose={props.onClose}>
        <Text>{failure}</Text>
      </Sheet>
    );
  if (props.document && !canEdit(props.document.content))
    return (
      <Sheet visible title="此小记暂不可编辑" onClose={props.onClose}>
        <Text>原始内容已保留，请使用更新版本打开。</Text>
      </Sheet>
    );
  return loaded ? (
    <MemoEditor {...props} {...loaded} />
  ) : (
    <Sheet
      visible
      fixedKeyboard
      scroll={false}
      fixedHeight={Math.min(Dimensions.get('screen').height * 0.78, 680)}
      title="读取小记…"
      onClose={props.onClose}
    >
      <Text>正在加载本地附件</Text>
    </Sheet>
  );
}
function MemoEditor({
  inline = false,
  listening = false,
  draft,
  task,
  document,
  targetBlock,
  onClose,
  onSaved,
  assets,
}: Props & { draft?: MemoDraft; assets: Record<string, string> }) {
  const repo = useRepository(),
    c = useTheme(),
    prefs = useEditorPreferences();
  const [sheetHeight] = useState(() => Math.min(Dimensions.get('screen').height * 0.78, 680));
  const [animateEntrance] = useState(() => !document || imageIds(document.content.payload).length === 0);
  const [opened, setOpened] = useState(inline);
  const dock = useKeyboardDock(0, 0, opened && !inline);
  const lock = useRef(false),
    picking = useRef(false),
    revision = useRef(document?.revision ?? 0),
    savedId = useRef(document?.id);
  const [tools, setTools] = useState<Record<string, boolean>>({ plainEmpty: !document });
  const keyboardInput = useRef<ElementRef<typeof NativeTextInput>>(null);
  const [saving, setSaving] = useState(false),
    [tags, setTags] = useState<string[]>(document?.tags ?? draft?.tags ?? []);
  const [tagsOpen, setTagsOpen] = useState(false),
    [tagDraft, setTagDraft] = useState(draft?.tagDraft ?? ''),
    [tagFocused, setTagFocused] = useState(false),
    [allTags, setAllTags] = useState<string[]>([]),
    [footerHeight, setFooterHeight] = useState(48);
  const [removedTags] = useState(() =>
    document ? ignoredMemoBodyTags(document.tags, extractText(document.content.payload)) : new Set<string>(),
  );
  useEffect(() => {
    let active = true;
    void repo
      .memoTags()
      .then((rows) => {
        if (active)
          setAllTags(
            rows.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'zh-CN')).map((row) => row.tag),
          );
      })
      .catch((error) => {
        if (active) console.warn('读取小记标签建议失败', error);
      });
    return () => {
      active = false;
    };
  }, [repo]);
  const addTags = (raw: string[]) =>
    setTags((current) => {
      const known = raw.filter((value) => allTags.includes(value));
      const next = addMemoTags(
        [...current, ...known],
        raw.filter((value) => !known.includes(value)),
      );
      for (const tag of next) removedTags.delete(tag);
      return next;
    });
  const removeTag = (tag: string) => {
    removedTags.add(tag);
    setTags((current) => current.filter((value) => value !== tag));
  };
  const [preview, setPreview] = useState<{ uri: string; position: number } | null>(null);
  const store = useMemo(() => memoDraftStore(repo, !!task), [repo, task]);
  const pending = useRef<ContentNode | undefined>(draft?.payload),
    queued = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const currentTags = useRef({ tags, tagDraft });
  currentTags.current = { tags, tagDraft };
  const writing = useRef<Promise<unknown> | undefined>(undefined);
  const flushDraft = () => {
    clearTimeout(queued.current);
    queued.current = undefined;
    if (document || !pending.current || lock.current) return;
    writing.current = store.write({ payload: pending.current, ...currentTags.current });
    return writing.current;
  };
  useEffect(() => {
    if (!inline || document) return;
    return registerInlineDraft(async () => {
      if (lock.current) throw Error('正在保存小记，请稍后再试');
      try {
        await (queued.current ? flushDraft() : writing.current);
      } catch (error) {
        schedule();
        throw error;
      }
    });
  }, [inline, document, store]);
  const schedule = () => {
    if (document || lock.current) return;
    clearTimeout(queued.current);
    queued.current = setTimeout(
      () =>
        perform(async () => {
          await flushDraft();
        }),
      350,
    );
  };
  const previousTags = useRef(currentTags.current);
  useEffect(() => {
    if (previousTags.current.tags === tags && previousTags.current.tagDraft === tagDraft) return;
    previousTags.current = { tags, tagDraft };
    schedule();
  }, [tags, tagDraft]);
  useEffect(() => {
    if (document) return;
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' && (!inline || queued.current))
        perform(async () => {
          await flushDraft();
        });
    });
    return () => {
      sub.remove();
      if (inline && queued.current) perform(async () => { await flushDraft(); });
      clearTimeout(queued.current);
    };
  }, [store, document]);
  const config = useMemo(
    () => [
      ...TenTapStartKit.filter((b) => b.name !== 'image'),
      ShiyeBridge.configureExtension({
        assets,
        dark: c.dark,
        viewState: {},
        presentation: { memo: true, inlineMemo: inline, documentId: document?.id, dark: c.dark },
      }),
    ],
    [],
  );
  const editor = useEditorBridge({
    initialContent:
      document?.content.payload ??
      draft?.payload ??
      (task
        ? {
            type: 'doc',
            content: [
              {
                type: 'taskList',
                content: [{ type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph' }] }],
              },
            ],
          }
        : emptyContent.payload),
    // Pin the source for this editing session to preserve unsaved edits and undo.
    customSource: useRef(editorHtml[usePreferences.getState().fontPlan]).current,
    webviewBaseURL: Platform.OS === 'android' ? 'file:///android_asset/' : undefined,
    bridgeExtensions: config,
    editable: true,
    autofocus: false,
    avoidKeyboard: false,
    rpcTimeoutMs: 5000,
  });
  const state = useBridgeState(editor);
  const adapter = useMemo(
    () => new EditorAdapter(document?.id ?? 'new-memo', editor as typeof editor & ShiyeEditorInstance),
    [editor],
  );
  useEffect(() => {
    adapter.activate();
    return () => adapter.dispose();
  }, [adapter]);
  useEffect(() => {
    if (inline || !state.isReady || !opened) return;
    const timer = setTimeout(
      () => {
        if (targetBlock) void adapter.execute('jumpBlock', { value: targetBlock }).catch(() => editor.focus('end'));
        else editor.focus('end');
      },
      Platform.OS === 'android' ? 150 : 0,
    );
    return () => clearTimeout(timer);
  }, [state.isReady, opened, adapter, targetBlock]);
  const editing = state.isFocused || tagFocused || tagsOpen;
  useEffect(() => {
    if (!inline || (listening && editing) || saving) return beginEditing();
  }, [inline, listening, editing, saving]);
  useEffect(() => {
    if (!inline || listening) return;
    if (queued.current) perform(async () => { await flushDraft(); });
    if (state.isFocused) editor.blur();
    setTagsOpen(false);
    setTagFocused(false);
  }, [inline, listening, state.isFocused]);
  useEffect(() => {
    if (!listening || !state.isReady) return;
    const show = Keyboard.addListener('keyboardDidShow', () => editor.updateScrollThresholdAndMargin(12));
    return () => show.remove();
  }, [listening, state.isReady, editor]);
  const closeInlineTags = useCallback(() => {
    setTagsOpen(false);
    setTagFocused(false);
  }, []);
  const [toolbarShown, setToolbarShown] = useState(false);
  useEffect(() => {
    if (!dock.visible) {
      setToolbarShown(false);
      return;
    }
    if (state.isFocused || tagFocused || tagsOpen) {
      if (dock.settled) setToolbarShown(true);
      return;
    }
    // Keep the toolbar through the brief native-input → WebView focus handoff.
    const timer = setTimeout(() => setToolbarShown(false), 120);
    return () => clearTimeout(timer);
  }, [dock.visible, dock.settled, state.isFocused, tagFocused, tagsOpen]);
  useEffect(() => {
    if (state.isReady)
      void adapter
        .execute('presentation', {
          value: JSON.stringify({
            memo: true,
            documentId: document?.id,
            dark: c.dark,
            spellcheck: prefs.spellcheck,
            markdownShortcuts: prefs.markdownShortcuts,
            occludedBottom: inline ? 0 : dock.inset + (toolbarShown || tagsOpen || tags.length ? footerHeight : 0),
          }),
        })
        .catch(() => {});
  }, [
    state.isReady,
    dock.inset,
    dock.visible,
    toolbarShown,
    tagsOpen,
    tags.length,
    footerHeight,
    c.dark,
    prefs.spellcheck,
    prefs.markdownShortcuts,
  ]);
  const pick = () =>
    perform(async () => {
      if (lock.current || picking.current) return;
      picking.current = true;
      try {
        const selection = adapter.selection();
        const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
        if (picked.canceled) return;
        const source = picked.assets[0];
        const image = await manipulateAsync(source.uri, source.width > 2000 ? [{ resize: { width: 2000 } }] : [], {
          compress: 0.85,
          format: SaveFormat.JPEG,
        });
        const assets = new AssetRepository(repo.db),
          assetId = await assets.importImage(image.uri, 'image/jpeg', image.width, image.height);
        await adapter.execute('image', { assetId, value: await assets.dataUrl(assetId), ...selection });
      } finally {
        picking.current = false;
      }
    });
  const save = (dismiss: SheetDismiss, asNote = false) =>
    perform(async () => {
      if (lock.current) return;
      lock.current = true;
      setSaving(true);
      try {
        const snapshot = await adapter.snapshot();
        if (!snapshot.text.trim() && !imageIds(snapshot.payload).length) throw new Error('请先写下内容或添加图片');
        const payload = task && !document ? withoutEmptyTaskTail(snapshot.payload) : snapshot.payload;
        const content = { type: 'richtext', schemaVersion: 1, payload };
        const title = snapshot.text.trim().slice(0, 24) || '图片小记';
        if (savedId.current) revision.current = await repo.save(savedId.current, revision.current, title, content);
        else {
          savedId.current = await repo.create('memo', null, title, content);
          revision.current = 1;
        }
        const parsed = savedMemoTags(tags, tagDraft, snapshot.text, removedTags);
        await repo.metadata(savedId.current, { tags: parsed, ...(asNote ? { presentation: 'note' } : {}) });
        await repo.publish(savedId.current, revision.current);
        if (!document) {
          clearTimeout(queued.current);
          pending.current = undefined;
          queued.current = undefined;
          writing.current = undefined;
          await store.clear();
        }
        // Refresh every memo section after the complete write.
        notifyDataChanged();
        dismiss(() => {
          lock.current = false;
          onClose();
          onSaved?.();
          notify(asNote ? '已转为笔记' : document ? '小记已更新' : task ? '待办已发布' : '小记已发布');
          if (asNote) router.push(`/document/${savedId.current}?edit=1`);
        });
      } catch (error) {
        lock.current = false;
        setSaving(false);
        if (pending.current) schedule();
        throw error;
      }
    });
  const historyActions = (
    <View
      style={{
        flexDirection: 'row',
        height: 30,
        paddingHorizontal: 2,
        borderRadius: 99,
        backgroundColor: c.mix('#0000000a', '#ffffff0f'),
      }}
    >
      {(['undo', 'redo'] as const).map((action) => {
        const disabled = saving || !state.isReady || !tools[action === 'undo' ? 'canUndo' : 'canRedo'];
        return (
          <Pressable
            key={action}
            accessibilityRole="button"
            accessibilityLabel={action === 'undo' ? '撤回' : '重做'}
            accessibilityState={{ disabled }}
            disabled={disabled}
            onPress={() => perform(() => adapter.execute(action))}
            style={{ width: 32, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 99 }}
          >
            <FigmaIcon
              name={action}
              size={17}
              color={disabled ? c.mix('#b8b9b4', '#5c5e63') : c.mix('#4a4d52', '#d4d5d8')}
            />
          </Pressable>
        );
      })}
    </View>
  );
  const richInput = (
    <RichText
      editor={editor}
      exclusivelyUseCustomOnMessage={false}
      showsVerticalScrollIndicator={!inline}
      showsHorizontalScrollIndicator={false}
      style={{ backgroundColor: 'transparent', opacity: inline && !state.isReady ? 0 : 1 }}
      originWhitelist={['about:blank', 'file:///android_asset/']}
      allowFileAccess={false}
      allowUniversalAccessFromFileURLs={false}
      javaScriptCanOpenWindowsAutomatically={false}
      onShouldStartLoadWithRequest={(request) =>
        request.url === 'file:///android_asset/' ||
        request.url === 'about:blank' ||
        request.url.startsWith('about:blank#')
      }
      onMessage={(event) => {
        try {
          const data = JSON.parse(event.nativeEvent.data);
          if (
            document &&
            handleKnowledgeMessage(data, repo, adapter, document.id, async () => {
              if (lock.current) throw new Error('请等待小记保存完成');
              const snapshot = await adapter.snapshot();
              revision.current = await repo.save(
                document.id,
                revision.current,
                snapshot.text.trim().slice(0, 24) || document.title,
                { ...document.content, payload: snapshot.payload },
              );
              await repo.metadata(document.id, {
                tags: savedMemoTags(tags, tagDraft, snapshot.text, removedTags),
              });
              onClose();
              onSaved?.();
              notifyDataChanged();
            })
          )
            return;
          if (!document && data.type === 'memo-draft' && data.payload?.type === 'doc') {
            pending.current = data.payload;
            schedule();
          }
          if (data.type === 'shiye-tools' && data.payload) setTools(data.payload);
          if (data.type === 'shiye-image' && Number.isFinite(data.payload?.position))
            perform(async () => {
              const uri = await new AssetRepository(repo.db).dataUrl(data.payload.assetId);
              setPreview({ uri, position: data.payload.position });
            });
        } catch {}
      }}
    />
  );
  const tagField = (
    <MemoTagEditor
      tags={tags}
      allTags={allTags}
      open={tagsOpen}
      draft={tagDraft}
      disabled={saving || !state.isReady}
      onDraft={setTagDraft}
      onAdd={addTags}
      onRemove={removeTag}
      onFocusChange={setTagFocused}
    />
  );
  const formatTools = (
    <View style={{ flexDirection: 'row', gap: 2 }}>
      {(['tag', 'list', 'image', 'todo'] as const).map((name) => (
        <Pressable
          disabled={!state.isReady || saving}
          accessibilityLabel={{ tag: '添加标签', list: '项目列表', image: '添加图片', todo: '待办' }[name]}
          key={name}
          onPress={() => {
            if (name === 'tag') {
              setTagsOpen((value) => !value);
              if (tagsOpen) {
                setTagFocused(false);
                editor.focus();
              }
            } else if (name === 'list') perform(() => adapter.execute('bulletList'));
            else if (name === 'image') pick();
            else perform(() => adapter.execute('taskList'));
          }}
          style={{
            width: 38,
            height: 38,
            alignItems: 'center',
            justifyContent: 'center',
            borderRadius: 11,
            backgroundColor: name === 'tag' && tagsOpen ? c.mix('#e8e8e9', '#414141') : 'transparent',
          }}
        >
          <FigmaIcon
            name={name}
            size={18}
            color={
              (name === 'tag' && tagsOpen) ||
              (name === 'list' && tools.bulletList) ||
              (name === 'todo' && tools.taskList)
                ? c.text
                : c.icon
            }
          />
        </Pressable>
      ))}
    </View>
  );
  const imagePreview = (
    <Modal visible={!!preview} transparent onRequestClose={() => setPreview(null)}>
      <View style={{ flex: 1, backgroundColor: '#111', justifyContent: 'center', padding: 20 }}>
        <Image
          source={preview ? { uri: preview.uri } : undefined}
          resizeMode="contain"
          style={{ width: '100%', height: '70%' }}
        />
        <Button onPress={() => setPreview(null)}>关闭预览</Button>
        <Button
          danger
          onPress={() =>
            perform(async () => {
              if (preview) await adapter.execute('deleteImage', { from: preview.position });
              setPreview(null);
            })
          }
        >
          移除图片
        </Button>
      </View>
    </Modal>
  );
  if (inline) {
    const disabled = !state.isReady || state.empty || saving;
    const collapse = () => {
      editor.blur();
      Keyboard.dismiss();
    };
    return (
      <>
        <FloatingMemo
          input={richInput}
          saving={saving}
          listening={listening}
          active={!!editing}
          onHidden={closeInlineTags}
          send={
            <SendButton label="发送小记" disabled={disabled} busy={saving}
              onPress={() => save((after) => { collapse(); after?.(); })} />
          }
          tools={
            <>
              {tagField}
              <ScrollView horizontal keyboardShouldPersistTaps="always" keyboardDismissMode="none"
                showsHorizontalScrollIndicator={false} style={{ marginRight: 48, marginBottom: 4 }}
                contentContainerStyle={{ flexGrow: 1, flexDirection: 'row', alignItems: 'center',
                  justifyContent: 'space-between', gap: 6, height: 48 }}>
                {formatTools}
                {historyActions}
              </ScrollView>
            </>
          }
        />
        {imagePreview}
      </>
    );
  }
  return (
    <Sheet
      animateEntrance={animateEntrance}
      headerActions={historyActions}
      scroll={false}
      fixedKeyboard
      onOpened={() => {
        setOpened(true);
        if (Platform.OS === 'android') keyboardInput.current?.focus();
      }}
      fixedHeight={sheetHeight}
      visible
      dismissible={!saving}
      title={document ? '修改小记' : '写小记'}
      onClose={() => {
        if (!lock.current)
          perform(async () => {
            await flushDraft();
            onClose();
          });
      }}
    >
      {(dismiss) => (
        <View ref={dock.ref} onLayout={dock.onLayout} style={{ flex: 1 }}>
          <Animated.View
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              borderWidth: 1,
              borderColor: c.mix('#dedee1', '#ffffff24'),
              borderRadius: 16,
              overflow: 'hidden',
              backgroundColor: c.mix(
                c.lightBackground === 'current' || state.isFocused
                  ? '#fff'
                  : c.lightBackground === 'mist'
                    ? '#f2f3f5'
                    : '#f4f3ee',
                '#393939',
              ),
            }}
          >
            {opened && richInput}
          </Animated.View>

          {opened && (
            <Animated.View
              pointerEvents={toolbarShown || tagsOpen || tags.length ? 'auto' : 'none'}
              onLayout={(event) => setFooterHeight(event.nativeEvent.layout.height)}
              style={{
                position: 'absolute',
                left: -20,
                right: -20,
                bottom: dock.bottom,
                opacity: toolbarShown || tagsOpen || tags.length ? 1 : 0,
                paddingHorizontal: 20,
                backgroundColor: c.sheet,
                borderTopWidth: 1,
                borderColor: c.line,
              }}
            >
              {tagField}
              <View
                style={{
                  height: toolbarShown ? 48 : 0,
                  overflow: 'hidden',
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                {formatTools}
                <Pressable
                  disabled={!state.isReady || state.empty || saving}
                  onPress={() => save(dismiss)}
                  style={({ pressed }) => ({
                    height: 32,
                    paddingHorizontal: 12,
                    borderRadius: 10,
                    justifyContent: 'center',
                    backgroundColor: c.mix('#2f3134', '#e6e6e3'),
                    opacity: !state.isReady || state.empty || saving ? 0.4 : pressed ? 0.65 : 1,
                  })}
                >
                  <Text style={{ fontSize: 13, fontWeight: '600', color: c.mix('#fff', '#18191b') }}>
                    {saving ? '保存中…' : '保存'}
                  </Text>
                </Pressable>
              </View>
            </Animated.View>
          )}
          {document && !dock.visible && (
            <View style={{ position: 'absolute', bottom: tags.length || tagsOpen ? footerHeight : 0, right: 0 }}>
              <Button subtle disabled={!state.isReady || state.empty || saving} onPress={() => save(dismiss, true)}>
                转为笔记
              </Button>
            </View>
          )}
          {Platform.OS === 'android' && (
            <NativeTextInput
              ref={keyboardInput}
              accessible={false}
              importantForAccessibility="no-hide-descendants"
              caretHidden
              showSoftInputOnFocus
              style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
            />
          )}
          {imagePreview}
        </View>
      )}
    </Sheet>
  );
}
