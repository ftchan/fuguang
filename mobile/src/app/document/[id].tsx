import { NoteFormatPanel } from '../../ui/NoteFormatPanel';
import type { FormatState } from '@yumo/editor-core/types.ts';
import { animateTo } from '../../ui/motion';
import { LibraryMark } from '../../ui/Covers';
import { History, Outline, ReferencePicker } from '../../ui/NotePanels';
import { notifyDataChanged } from '../../storage/changes';
import { Plus } from 'lucide-react-native';
import { Platform } from 'react-native';
import { shareAttachment } from '../../storage/attachments';
import { handleKnowledgeMessage } from '../../editor/knowledgeBridge';
import { lightArticleCSS } from '../../ui/lightBackground';
import type { TableInfo } from '../../editor/tableEditing';
import { useKeyboardDock } from '../../ui/useKeyboardDock';
import { beginEditing } from '../../editor/editingActivity';
import { useSyncRuntime } from '../../sync/SyncService';
import { hashBytes } from '../../sync/S3Provider';
import { strToU8 } from 'fflate';
import { Text } from '../../ui/Typography';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  AppState,
  BackHandler,
  Image,
  Keyboard,
  Linking,
  Modal,
  Pressable,
  View,
  useWindowDimensions,
} from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useFocusEffect, useLocalSearchParams, usePreventRemove, useNavigation, router } from 'expo-router';
import type { StackNavigationProp } from 'expo-router/js-stack';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { RichText, useEditorBridge, useBridgeState, TenTapStartKit } from '@10play/tentap-editor';
import {
  Search, ListTree, SquarePen, KeyboardOff, Heading1, Heading2,
  MoreHorizontal,
  Bold,
  Italic,
  Strikethrough,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  ImagePlus,
  Link,
  Table2,
  Minus,
  Undo2,
  Redo2,
} from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { useQuery, useRepository } from '../../storage/hooks';
import { AssetRepository } from '../../storage/AssetRepository';
import { canEdit, extractText, type ContentEnvelope, type ContentNode, type Document } from '../../domain/document';
import {
  Button,
  Empty,
  Field,
  Sheet,
  SheetAction,
  TopBar,
  message,
  perform,
  BarAction,
  navigateBack,
} from '../../ui/components';
import { usePreferences, useTheme } from '../../ui/theme';
import { ShiyeBridge, type EditorCommand, type ShiyeEditorInstance } from '../../editor/bridge';
import { editorHtml } from '../../editor/generated/editorHtml';
import { EditorAdapter } from '../../editor/EditorAdapter';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { notify } from '../../ui/notices';
import { ReadableExportService } from '../../storage/ReadableExportService';
import { MarkdownService } from '../../storage/MarkdownService';
import { useEditorPreferences } from '../../ui/preferences';
import { ConfirmDialog, type ConfirmRequest } from '../../ui/ConfirmDialog';
import { Autosave, type SaveStatus } from '../../editor/Autosave';
import { ReadingPlaceholder } from '../../ui/ReadingPlaceholder';

function assetIds(node: ContentNode): string[] {
  return [
    ...(typeof node.attrs?.assetId === 'string' ? [node.attrs.assetId] : []),
    ...(node.content ?? []).flatMap(assetIds),
  ];
}

// Keep WebView creation, content serialization and document queries out of the
// stack's opening animation. The fallback also handles restored/no-animation routes.
export default function DocumentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <DocumentEntry key={id} />;
}

function DocumentEntry() {
  const navigation = useNavigation<StackNavigationProp<Record<string, object | undefined>>>();
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [revealed, setRevealed] = useState(false);
  const reveal = useCallback(() => setRevealed(true), []);
  const [entered, setEntered] = useState(false);
  useEffect(() => {
    let active = true;
    const finish = () => {
      if (active) setEntered(true);
    };
    const unsubscribe = navigation.addListener('transitionEnd', (event) => {
      if (!event.data.closing) finish();
    });
    const fallback = setTimeout(finish, 450);
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (reduced) finish();
    });
    return () => {
      active = false;
      clearTimeout(fallback);
      unsubscribe();
    };
  }, [navigation]);
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <LoadedDocumentScreen onReady={reveal} entered={entered} />
      {!revealed && (
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: c.background,
              paddingTop: insets.top,
              paddingLeft: insets.left,
              paddingRight: insets.right,
            },
          ]}
        >
          <TopBar title="" />
          <ReadingPlaceholder />
        </View>
      )}
    </View>
  );
}

function LoadedDocumentScreen({ onReady, entered }: { onReady(): void; entered: boolean }) {
  const { id, edit, new: isNew } = useLocalSearchParams<{ id: string; edit?: string; new?: string }>(),
    repo = useRepository(),
    c = useTheme();
  const syncing = useSyncRuntime((s) => s.running);
  const query = useQuery(async () => {
    const doc = await repo.get(id);
    if (!doc || doc.deletedAt) throw new Error('文档不存在或已移入回收站');
    const publishedTask = repo.published(id);
    const [published, assets, viewState, editorViewState, libraries, directory] = await Promise.all([
      publishedTask,
      publishedTask.then((value) =>
        new AssetRepository(repo.db).resolve([
          ...assetIds(doc.content.payload),
          ...assetIds(value?.content.payload ?? doc.content.payload),
        ]),
      ),
      repo.viewState(id),
      repo.viewState(id, 'editor'),
      repo.libraries(),
      doc.knowledgeBaseId ? repo.directory(doc.knowledgeBaseId) : [],
    ]);
    const libraryName =
      doc.presentation === 'memo'
        ? '小记'
        : (libraries.find((library) => library.id === doc.knowledgeBaseId)?.name ?? '收件箱');
    const parentId = directory.find((entry) => entry.documentId === id)?.parentId;
    const location = { libraryName, breadcrumb: directory.find((entry) => entry.id === parentId)?.name ?? libraryName };
    void repo.recordView(id).catch((error) => console.warn('笔记浏览记录未更新', error));
    return { doc, published, assets, viewState, editorViewState, location };
  }, [id, repo]);
  const data = query.data?.doc.id === id ? query.data : undefined;
  const identity = useMemo(
    () => (data ? hashBytes(strToU8(JSON.stringify([data.doc, data.published]))) : id),
    [data, id],
  );
  useEffect(() => {
    if (query.error || (syncing && edit === '1')) onReady();
  }, [query.error, syncing, edit, onReady]);
  if (query.error)
    return (
      <SafeAreaView style={{ flex: 1 }}>
        <Empty title="无法打开文档" detail={query.error} action={<Button onPress={query.refresh}>重试</Button>} />
        <Button onPress={() => navigateBack()}>返回</Button>
      </SafeAreaView>
    );
  if (!data || !entered) return null;
  return (
    <DocumentEditor
      key={`${id}:${identity}`}
      initial={data.doc}
      location={data.location}
      onReady={onReady}
      assets={data.assets}
      viewState={data.viewState}
      editorViewState={data.editorViewState}
      published={data.published}
      isNew={isNew === '1'}
      initiallyEditing={edit === '1'}
    />
  );
}

function DocumentEditor({
  initial,
  location,
  onReady,
  published,
  isNew,
  assets,
  viewState,
  editorViewState,
  initiallyEditing,
}: {
  location: { libraryName: string; breadcrumb: string };
  onReady(): void;
  published: Awaited<ReturnType<ReturnType<typeof useRepository>['published']>>;
  isNew: boolean;
  editorViewState: { scrollTop?: number; from?: number; to?: number };
  initial: Document;
  assets: Record<string, string>;
  viewState: { scrollTop?: number; from?: number; to?: number };
  initiallyEditing: boolean;
}) {
  const { block: targetBlock } = useLocalSearchParams<{ block?: string }>();
  const c = useTheme(),
    repo = useRepository(),
    insets = useSafeAreaInsets(),
    dimensions = useWindowDimensions();
  const readerFont = usePreferences((s) => s.readerFont),
    readerLine = usePreferences((s) => s.readerLine);
  const [readerContent, setReaderContent] = useState(published?.content ?? initial.content),
    [readerTitle, setReaderTitle] = useState(published?.title ?? initial.title);
  const prefs = useEditorPreferences();
  const [readerUpdatedAt, setReaderUpdatedAt] = useState(published?.updatedAt ?? initial.updatedAt),
    [hasPublished, setHasPublished] = useState(!!published);
  const [publishing, setPublishing] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null),
    actionLock = useRef(false);
  const transition = useRef(new Animated.Value(initiallyEditing ? 1 : 0)).current;
  const reducedMotion = useRef(false),
    transitioning = useRef(false);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      reducedMotion.current = value;
    });
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      reducedMotion.current = value;
    });
    return () => sub.remove();
  }, []);
  const supported = useMemo(() => canEdit(initial.content) && !initial.deletedAt, [initial.content, initial.deletedAt]);
  // Avoid creating a second full document DOM while a large article is being read.
  const allowPrewarm = useMemo(() => {
    const pending = [initial.content.payload];
    let nodes = 0,
      characters = 0;
    while (pending.length) {
      const node = pending.pop()!;
      characters += node.text?.length ?? 0;
      if (++nodes > 500 || characters > 30000) return false;
      for (const child of node.content ?? []) pending.push(child);
    }
    return true;
  }, [initial.content]);
  const [readerReady, setReaderReady] = useState(false);
  const readerReadyCallback = useCallback(() => {
    setReaderReady(true);
    onReady();
  }, [onReady]);
  const [readerMounted, setReaderMounted] = useState(!initiallyEditing);
  const [editorMounted, setEditorMounted] = useState(initiallyEditing && supported);
  useFocusEffect(
    useCallback(() => {
      if (!readerReady || editorMounted || !supported || !allowPrewarm) return;
      const task = requestIdleCallback(() => setEditorMounted(true), { timeout: 1200 });
      return () => cancelIdleCallback(task);
    }, [readerReady, editorMounted, supported, allowPrewarm]),
  );
  const [titleScrolled, setTitleScrolled] = useState(false);
  const [editing, setEditing] = useState(initiallyEditing && supported),
    [title, setTitle] = useState(initial.title);
  useEffect(() => (editing ? beginEditing() : undefined), [editing]);
  const [status, setStatus] = useState<SaveStatus>('saved'),
    [wordCount, setWordCount] = useState(() => extractText(initial.content.payload).replace(/\s/g, '').length);
  const readerAdapter = useRef<EditorAdapter | null>(null);
  const [format, setFormat] = useState<FormatState | null>(null);
  const [panel, setPanel] = useState<
    | 'format'
    | 'history'
    | 'outline'
    | 'reference'
    | 'insert'
    | 'more'
    | 'export'
    | 'link'
    | 'table'
    | 'move'
    | 'tags'
    | 'code'
    | 'image'
    | null
  >(null);
  const imagePicking = useRef(false);
  const imagePosition = useRef<number | undefined>(undefined),
    imageAsset = useRef<string | undefined>(undefined);
  const [value, setValue] = useState('');
  const [tableState, setTableState] = useState<TableInfo | null>(null);
  const [tableRange, setTableRange] = useState<{ axis: 'row' | 'column'; start: number; end: number } | null>(null);
  const [tableBusy, setTableBusy] = useState(false),
    tableLock = useRef(false);
  const [tableError, setTableError] = useState('');
  const keyboard = useKeyboardDock(insets.bottom + 12, 8, editing);
  const toolbarHeight = 52;
  const keyboardVisible = keyboard.visible;
  const [failure, setFailure] = useState(''),
    [savedAt, setSavedAt] = useState(initial.updatedAt);
  const [leaving, setLeaving] = useState(false),
    [preview, setPreview] = useState<string | null>(null);
  const alive = useRef(true),
    titleRef = useRef(title),
    revision = useRef(initial.revision);
  const autosave = useRef<Autosave | null>(null),
    selection = useRef<{ from: number; to: number } | undefined>(undefined);
  const config = useMemo(
    () => [
      ...TenTapStartKit.filter((b) => b.name !== 'image'),
      ShiyeBridge.configureExtension({
        assets, dark: c.dark, viewState: editorViewState,
        presentation: { reading: false, editingHeader: initial.presentation === 'note', documentId: initial.id,
          title, libraryName: location.libraryName, dark: c.dark, titleDisabled: true },
      }),
    ],
    [],
  );
  const editor = useEditorBridge({
    initialContent: supported ? initial.content.payload : '<p>此内容需要更新版本的浮光笔记才能打开。原始载荷已保留。</p>',
    // Pin the source for this editing session to preserve unsaved edits and undo.
    customSource: useRef(editorHtml[usePreferences.getState().fontPlan]).current,
    webviewBaseURL: Platform.OS === 'android' ? 'file:///android_asset/' : undefined,
    bridgeExtensions: config,
    editable: editing && supported && !publishing,
    avoidKeyboard: false, // Native layout already ends the WebView above the toolbar.
    rpcTimeoutMs: 5000,
    mergeStyles: true,
    onChange: () => {
      if (supported) autosave.current?.changed();
    },
  });
  const adapter = useMemo(
    () => new EditorAdapter(initial.id, editor as typeof editor & ShiyeEditorInstance),
    [editor, initial.id],
  );
  const editorState = useBridgeState(editor);
  const jumped = useRef(false);
  useEffect(() => {
    if (editorState.isReady && initiallyEditing && targetBlock && !jumped.current) {
      jumped.current = true;
      void adapter.execute('jumpBlock', { value: targetBlock }).catch(message);
    }
  }, [editorState.isReady, targetBlock]);
  const [activeTools, setActiveTools] = useState<Record<string, boolean>>({}),
    [toolbarPosition, setToolbarPosition] = useState({ x: 0, width: 0, content: 0 });
  const [metadata, setMetadata] = useState(initial);
  const kindLabel = metadata.presentation === 'memo' ? '小记' : '笔记';
  const extras = useQuery(async () => {
    const libraries = await repo.libraries();
    const needed = panel === 'move' ? libraries : libraries.filter((k) => k.id === metadata.knowledgeBaseId);
    const directories = await Promise.all(
      needed.map(async (library) => ({ library, entries: await repo.directory(library.id) })),
    );
    return { libraries, directories };
  }, [repo, metadata.knowledgeBaseId, panel === 'move']);
  const disablePrevention = usePreventRemove(supported && !leaving, ({ repeat }) => {
    if (actionLock.current) return;
    void autosave.current
      ?.flush()
      .then(() => {
        if (editing) {
          closeEdit();
          return;
        }
        setLeaving(true);
        repeat();
      })
      .catch((e) => {
        setFailure(String(e));
        message(e);
      });
  });

  useEffect(() => {
    alive.current = true;
    adapter.activate();
    const saver = new Autosave(
      async () => {
        const snapshotTitle = titleRef.current;
        const snapshot = await adapter.snapshot();
        const next = await repo.save(initial.id, revision.current, snapshotTitle, {
          type: 'richtext',
          schemaVersion: 1,
          payload: snapshot.payload,
        });
        revision.current = next;
        if (alive.current) {
          setSavedAt(Date.now());
          setFailure('');
          setWordCount(extractText(snapshot.payload).replace(/\s/g, '').length);
        }
      },
      (next) => {
        if (alive.current) setStatus(next);
      },
    );
    autosave.current = saver;
    const background = AppState.addEventListener('change', (state) => {
      if (state !== 'active')
        void saver.flush().catch((e) => {
          if (alive.current) setFailure(String(e));
        });
    });
    return () => {
      alive.current = false;
      background.remove();
      saver.dispose();
      adapter.dispose();
    };
  }, [adapter, initial.id, repo, supported]);
  useEffect(() => {
    if (!editorState.isReady) return;
    editor.injectCSS(
      `body { color: ${c.body}; background: ${c.background}; } body pre { background: ${c.surface}; } ${lightArticleCSS(c.lightBackground, c.dark)}`,
      'shiye-theme',
    );
  }, [editor, c.body, c.background, c.surface, c.lightBackground, c.dark, editorState.isReady]);
  useEffect(() => {
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      if (panel) {
        closePanel();
        return true;
      }
      if (keyboardVisible) {
        Keyboard.dismiss();
        return true;
      }
      if (editing) {
        closeEdit();
        return true;
      }
      return false;
    });
    return () => back.remove();
  }, [panel, keyboardVisible, editing]);

  useEffect(() => {
    if (initiallyEditing && editorState.isReady) onReady();
  }, [initiallyEditing, editorState.isReady, onReady]);
  const libraryName =
    extras.data?.libraries.find((k) => k.id === metadata.knowledgeBaseId)?.name ?? location.libraryName;
  const directory = extras.data?.directories.find((k) => k.library.id === metadata.knowledgeBaseId)?.entries;
  const parentId = directory?.find((e) => e.documentId === initial.id)?.parentId;
  const breadcrumb = directory?.find((e) => e.id === parentId)?.name ?? (directory ? libraryName : location.breadcrumb);
  const statusLabel = { error: '保存失败 · 点击重试', saved: '草稿已保存', dirty: '待保存', saving: '保存中…' }[status];
  useEffect(() => {
    if (!editorState.isReady) return;
    void adapter
      .execute('presentation', {
        value: JSON.stringify({
          reading: false,
          documentId: initial.id,
          editingHeader: metadata.presentation === 'note',
          titleDisabled: !editing || !supported || publishing,
          libraryName,
          statusLabel,
          showWordCount: prefs.showWordCount,
          title,
          breadcrumb,
          words: wordCount,
          updatedAt: savedAt,
          dark: c.dark,
          spellcheck: prefs.spellcheck,
          markdownShortcuts: prefs.markdownShortcuts,
          fontSize: { small: 13, standard: 15, large: 18 }[readerFont],
          lineHeight: { compact: 1.7, comfortable: 2.05, loose: 2.35 }[readerLine],
        }),
      })
      .catch((e) => {
        if (alive.current) setFailure(String(e));
      });
  }, [
    adapter,
    editing,
    metadata.presentation,
    title,
    breadcrumb,
    wordCount,
    savedAt,
    c.dark,
    readerFont,
    readerLine,
    prefs.spellcheck,
    prefs.markdownShortcuts,
    prefs.showWordCount,
    libraryName,
    statusLabel,
    supported,
    publishing,
    editorState.isReady,
  ]);

  const panelRequest = useRef(0);
  function openPanel(type: typeof panel) {
    if (type === 'move' && metadata.presentation !== 'note') return;
    if (actionLock.current || transitioning.current) return;
    const request = ++panelRequest.current;
    if (type === 'format') {
      selection.current = undefined;
      perform(async () => {
        const reply = await adapter.execute('formatInfo');
        if (!alive.current || request !== panelRequest.current || !reply.format) return;
        const { from, to } = reply.format;
        selection.current = { from, to };
        setFormat(reply.format);
        setPanel('format');
      });
      return;
    }
    selection.current =
      type === 'reference' || type === 'link' || type === 'table' || type === 'code'
        ? adapter.selection()
        : undefined;
    if (type === 'table') {
      setTableError('');
      setTableRange(null);
      Keyboard.dismiss();
      void adapter
        .execute('tableInfo')
        .then((reply) => {
          if (!alive.current || request !== panelRequest.current) return;
          setTableState(reply.table ?? null);
          setPanel(type);
        })
        .catch((error) => {
          if (!alive.current || request !== panelRequest.current) return;
          setTableState(null);
          setTableError(String(error));
          setPanel(type);
        });
      return;
    }
    setValue(type === 'tags' ? metadata.tags.join('，') : type === 'link' ? (editorState.activeLink ?? '') : '');
    setPanel(type);
  }
  function closePanel() {
    panelRequest.current++;
    selection.current = undefined;
    setPanel(null);
  }
  async function command(action: EditorCommand, text?: string) {
    const target = selection.current;
    selection.current = undefined;
    await adapter.execute(action, { value: text, ...target });
    selection.current = undefined;
    setPanel(null);
  }
  async function tableAction(action: EditorCommand, value?: string) {
    if (tableLock.current) return;
    tableLock.current = true;
    setTableBusy(true);
    setTableError('');
    const target = selection.current;
    selection.current = undefined;
    try {
      const reply = await adapter.execute(action, { value, ...target });
      setTableState(reply.table ?? null);
      if (!['selectRows', 'selectColumns'].includes(action)) {
        const next = reply.table;
        setTableRange(
          next?.selection === 'row'
            ? { axis: 'row', start: next.rowStart, end: next.rowEnd }
            : next?.selection === 'column'
              ? { axis: 'column', start: next.colStart, end: next.colEnd }
              : null,
        );
      }
      if (['table', 'afterTable', 'deleteTable'].includes(action) || !reply.table) setPanel(null);
    } catch (error) {
      setTableError(error instanceof Error ? error.message : String(error));
    } finally {
      tableLock.current = false;
      setTableBusy(false);
    }
  }
  function selectTableAxis(axis: 'row' | 'column', index: number) {
    if (tableLock.current) return;
    const range =
      tableRange?.axis === axis && (index < tableRange.start || index > tableRange.end)
        ? { axis, start: Math.min(tableRange.start, index), end: Math.max(tableRange.end, index) }
        : { axis, start: index, end: index };
    setTableRange(range);
    void tableAction(axis === 'row' ? 'selectRows' : 'selectColumns', JSON.stringify(range));
  }
  async function pickImage(replace = false) {
    if (imagePicking.current || actionLock.current) return;
    imagePicking.current = true;
    try {
      if (!replace) selection.current = adapter.selection();
      const picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
      if (picked.canceled) return;
      const image = picked.assets[0];
      const resized = await manipulateAsync(image.uri, image.width > 2000 ? [{ resize: { width: 2000 } }] : [], {
        compress: 0.85,
        format: SaveFormat.JPEG,
      });
      const repository = new AssetRepository(repo.db),
        assetId = await repository.importImage(resized.uri, 'image/jpeg', resized.width, resized.height);
      await adapter.execute(replace ? 'replaceImage' : 'image', {
        assetId,
        value: await repository.dataUrl(assetId),
        ...(replace ? { from: imagePosition.current } : selection.current),
      });
      selection.current = undefined;
      setPanel(null);
    } finally {
      imagePicking.current = false;
      selection.current = undefined;
    }
  }
  function startEdit() {
    if (transitioning.current || !supported) return;
    setEditorMounted(true);
    transitioning.current = true;
    setEditing(true);
    transition.setValue(0);
    animateTo(transition, 1, reducedMotion.current ? 0 : 360).start(() => {
      transitioning.current = false;
    });
  }
  async function closeEdit(after?: () => void, duringPublish = false) {
    if (transitioning.current || (actionLock.current && !duringPublish)) return;
    transitioning.current = true;
    if (!duringPublish && editing) autosave.current?.changed();
    try {
      await autosave.current?.flush();
    } catch (error) {
      setFailure(String(error));
      message(error);
      transitioning.current = false;
      return;
    }
    let draft: Awaited<ReturnType<EditorAdapter['snapshot']>> | undefined;
    if (!hasPublished) {
      try {
        draft = await adapter.snapshot();
      } catch (error) {
        setFailure(String(error));
        message(error);
        transitioning.current = false;
        return;
      }
    }
    setReaderMounted(true);
    transitioning.current = true;
    Keyboard.dismiss();
    await new Promise<void>((resolve) =>
      animateTo(transition, 0, reducedMotion.current ? 0 : 320).start(({ finished }) => {
        transitioning.current = false;
        if (finished) {
          setEditing(false);
          if (draft) {
            setReaderContent({ type: 'richtext', schemaVersion: 1, payload: draft.payload });
            setReaderTitle(titleRef.current);
            setReaderUpdatedAt(Date.now());
          }
          after?.();
        }
        resolve();
      }),
    );
  }
  async function publish() {
    if (actionLock.current || transitioning.current) return;
    actionLock.current = true;
    setPublishing(true);
    try {
      autosave.current?.changed();
      await autosave.current?.flush();
      await repo.publish(initial.id, revision.current);
      const committed = await repo.published(initial.id);
      if (!committed) throw new Error('未能读取发布版本');
      await closeEdit(() => {
        setReaderContent(committed.content);
        setReaderTitle(committed.title);
        setReaderUpdatedAt(committed.updatedAt);
        setHasPublished(true);
        notify('已发布到本机');
        if (isNew) {
          setLeaving(true);
          disablePrevention();
          navigateBack();
        }
      }, true);
    } finally {
      actionLock.current = false;
      setPublishing(false);
    }
  }
  const toolGroups: {
    label: string;
    action?: EditorCommand;
    value?: string;
    icon?: typeof Bold;
    panel?: 'format' | 'insert' | 'link' | 'table' | 'code';
    image?: boolean;
  }[][] = [
    [{ label: '插入内容', panel: 'insert', icon: Plus }, { label: '段落与文字格式', panel: 'format' }],
    [
      { label: '一级标题', action: 'heading', value: '1', icon: Heading1 },
      { label: '二级标题', action: 'heading', value: '2', icon: Heading2 },
      { label: '加粗', action: 'bold', icon: Bold },
      { label: '斜体', action: 'italic', icon: Italic },
      { label: '删除线', action: 'strike', icon: Strikethrough },
    ],
    [
      { label: '无序列表', action: 'bulletList', icon: List },
      { label: '有序列表', action: 'orderedList', icon: ListOrdered },
      { label: '待办', action: 'taskList', icon: ListTodo },
      { label: '引用', action: 'blockquote', icon: Quote },
    ],
    [
      { label: '图片', image: true, icon: ImagePlus },
      { label: '链接', panel: 'link', icon: Link },
      { label: '表格', panel: 'table', icon: Table2 },
      { label: '分割线', action: 'divider', icon: Minus },
    ],
  ];
  return (
    <View style={{ flex: 1, backgroundColor: c.background }}>
      <Animated.View
        pointerEvents={editing ? 'none' : 'auto'}
        accessibilityElementsHidden={editing}
        importantForAccessibility={editing ? 'no-hide-descendants' : 'auto'}
        style={[
          StyleSheet.absoluteFill,
          {
            top: insets.top,
            left: insets.left,
            right: insets.right,
            transform: [
              {
                translateX: transition.interpolate({ inputRange: [0, 1], outputRange: [0, -dimensions.width * 0.28] }),
              },
            ],
          },
        ]}
      >
        {readerMounted && (
          <ReaderLayer
            adapterRef={readerAdapter}
            onOutline={() => openPanel('outline')}
            onReady={readerReadyCallback}
            document={{ ...metadata, updatedAt: readerUpdatedAt }}
            draft={!hasPublished}
            content={readerContent}
            title={readerTitle}
            libraryName={libraryName}
            breadcrumb={breadcrumb}
            assets={assets}
            viewState={viewState}
            onEdit={startEdit}
            onMore={() => openPanel('more')}
            onImage={(id) => perform(async () => setPreview(await new AssetRepository(repo.db).dataUrl(id)))}
          />
        )}
        <Animated.View
          pointerEvents="none"
          style={[
            StyleSheet.absoluteFill,
            {
              backgroundColor: '#000',
              opacity: transition.interpolate({ inputRange: [0, 1], outputRange: [0, 0.06] }),
            },
          ]}
        />
      </Animated.View>
      <Animated.View
        ref={keyboard.ref}
        onLayout={keyboard.onLayout}
        pointerEvents={editing ? 'auto' : 'none'}
        accessibilityElementsHidden={!editing}
        importantForAccessibility={editing ? 'auto' : 'no-hide-descendants'}
        style={[
          StyleSheet.absoluteFill,
          {
            top: insets.top,
            left: insets.left,
            right: insets.right,
            backgroundColor: c.background,
            transform: [
              { translateX: transition.interpolate({ inputRange: [0, 1], outputRange: [dimensions.width, 0] }) },
            ],
            boxShadow: '-12px 0px 30px #1e211c14',
          },
        ]}
      >
        {/* Give Android and ProseMirror the same visible viewport, even during IME resize. */}
        <View style={{ flex: 1, paddingBottom: editing && supported ? keyboard.inset + toolbarHeight : 0 }}>
          <TopBar
            title={titleScrolled ? title || `无标题${kindLabel}` : '草稿'}
            backLabel="保存草稿并返回"
            onBack={() => void closeEdit()}
            action={<>
              <BarAction label="撤销" icon={Undo2} disabled={publishing || !editorState.isReady || !activeTools.canUndo}
                onPress={() => perform(() => command('undo'))} />
              <BarAction label="重做" icon={Redo2} disabled={publishing || !editorState.isReady || !activeTools.canRedo}
                onPress={() => perform(() => command('redo'))} />
              <BarAction label="更多" icon={MoreHorizontal} onPress={() => openPanel('more')} />
              <Pressable accessibilityRole="button" accessibilityLabel="发布" disabled={publishing || !editorState.isReady || !supported}
                onPress={() => perform(publish)} style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center',
                  marginHorizontal: 6, opacity: publishing || !editorState.isReady || !supported ? 0.45 : pressed ? 0.7 : 1 })}>
                <View style={{ backgroundColor: c.primaryFill, paddingHorizontal: 13, paddingVertical: 7, borderRadius: 9 }}>
                  <Text style={{ color: '#fff', fontSize: 14, fontWeight: '600' }}>{publishing ? '发布中…' : '发布'}</Text>
                </View>
              </Pressable>
            </>}
          />
          {!!failure && (
            <Pressable
              onPress={() =>
                perform(async () => {
                  await autosave.current?.flush();
                })
              }
            >
              <Text style={{ padding: 12, color: c.danger, fontSize: 12 }}>{failure}</Text>
            </Pressable>
          )}
          {editorMounted && (
            <RichText
              editor={editor}
              style={{ backgroundColor: c.background }}
              exclusivelyUseCustomOnMessage={false}
              onMessage={(event) => {
                try {
                  const eventData = JSON.parse(event.nativeEvent.data);
                  if (
                    handleKnowledgeMessage(eventData, repo, adapter, initial.id, async () => {
                      await autosave.current?.flush();
                    })
                  )
                    return;
                  if (eventData.type === 'shiye-title') {
                    titleRef.current = String(eventData.payload.title);
                    setTitle(titleRef.current);
                    autosave.current?.changed();
                  }
                  if (eventData.type === 'shiye-title-visible' && adapter.acceptsTitle(eventData.payload)) setTitleScrolled(!!eventData.payload.hidden);
                  if (eventData.type === 'shiye-move') openPanel('move');
                  if (eventData.type === 'shiye-flush')
                    perform(async () => {
                      await autosave.current?.flush();
                    });
                  if (eventData.type === 'shiye-view' && Number.isFinite(eventData.payload?.scrollTop))
                    void repo.saveViewState(initial.id, eventData.payload, 'editor').catch(() => {});
                  if (eventData.type === 'shiye-tools' && eventData.payload) setActiveTools(eventData.payload);
                  if (eventData.type === 'shiye-file') perform(() => shareAttachment(repo, eventData.payload));
                  if (eventData.type === 'shiye-image' && typeof eventData.payload?.assetId === 'string') {
                    if (editing && Number.isFinite(eventData.payload.position)) {
                      imagePosition.current = eventData.payload.position;
                      imageAsset.current = eventData.payload.assetId;
                      setPanel('image');
                    } else
                      perform(async () =>
                        setPreview(await new AssetRepository(repo.db).dataUrl(eventData.payload.assetId)),
                      );
                  }
                  if (
                    eventData.type === 'shiye-link' &&
                    typeof eventData.payload?.href === 'string' &&
                    /^(https?:\/\/|mailto:)/i.test(eventData.payload.href)
                  )
                    perform(() => Linking.openURL(eventData.payload.href));
                } catch {
                  /* Ignore messages outside this app-specific event contract. */
                }
              }}
              originWhitelist={['about:blank', 'file:///android_asset/']}
              allowFileAccess={false}
              allowUniversalAccessFromFileURLs={false}
              javaScriptCanOpenWindowsAutomatically={false}
              onShouldStartLoadWithRequest={(request) =>
                request.url === 'file:///android_asset/' ||
                request.url === 'about:blank' ||
                request.url.startsWith('about:blank#')
              }
              onError={(event) => {
                setFailure(event.nativeEvent.description);
              }}
            />
          )}
        </View>
        {editing && supported && (
          <Animated.View
            style={{
              position: 'absolute',
              bottom: keyboard.bottom,
              left: 12, right: 12, height: toolbarHeight,
              paddingHorizontal: 6, borderRadius: 18,
              boxShadow: c.dark ? '0px 4px 18px #00000055' : '0px 4px 18px #162a451a',
              backgroundColor: c.background, borderWidth: StyleSheet.hairlineWidth,
              borderColor: c.line, flexDirection: 'row', alignItems: 'center',
            }}
          >
            <View style={{ flex: 1, minWidth: 0, height: 46, overflow: 'hidden' }}>
              <ScrollView
                horizontal
                nestedScrollEnabled
                disallowInterruption
                directionalLockEnabled
                keyboardDismissMode="none"
                keyboardShouldPersistTaps="always"
                accessibilityLabel="笔记格式工具栏"
                onLayout={(event) => setToolbarPosition((p) => ({ ...p, width: event.nativeEvent.layout.width }))}
                onContentSizeChange={(content) => setToolbarPosition((p) => ({ ...p, content }))}
                scrollEventThrottle={32}
                onScroll={(event) => setToolbarPosition((p) => ({ ...p, x: event.nativeEvent.contentOffset.x }))}
                showsHorizontalScrollIndicator={false}
                style={{ flex: 1, minWidth: 0 }}
                contentContainerStyle={{ alignItems: 'center', flexDirection: 'row', flexShrink: 0 }}
              >
                {toolGroups.map((group, index) => (
                  <View
                    key={index}
                    style={{
                      flexShrink: 0,
                      flexDirection: 'row',
                      alignItems: 'center',
                      gap: 2,
                      paddingHorizontal: 4,
                      borderLeftWidth: index ? 1 : 0,
                      borderColor: c.line,
                      marginLeft: index ? 2 : 0,
                    }}
                  >
                    {group.map((tool) => {
                      if (tool.panel === 'table' && !activeTools.table) return null;
                      const Icon = tool.icon,
                        key =
                          tool.action === 'heading'
                            ? `heading${tool.value}`
                            : (tool.action ?? (tool.panel === 'code' ? 'codeBlock' : (tool.panel ?? ''))),
                        active = !!activeTools[key],
                        disabled = publishing || !editorState.isReady;
                      return (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ selected: active, disabled }}
                          disabled={disabled}
                          accessibilityLabel={tool.label}
                          key={tool.label}
                          onPress={() => {
                            if (tool.image) perform(() => pickImage());
                            else if (tool.panel) openPanel(tool.panel);
                            else if (tool.action) perform(() => command(tool.action!, tool.value));
                          }}
                          style={{
                            width: 44, height: 44, alignItems: 'center', justifyContent: 'center',
                            opacity: disabled ? 0.35 : 1,
                          }}
                        >
                          <View style={{ width: 36, height: 36, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
                            backgroundColor: active ? c.soft : 'transparent' }}>
                            {Icon ? <Icon size={20} strokeWidth={1.8} color={active ? c.accent : c.icon} />
                              : <Text style={{ fontSize: 16, fontWeight: '500', color: c.text }}>Aa</Text>}
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
              </ScrollView>
              {toolbarPosition.x > 2 && <ToolbarFade side="left" />}
              {toolbarPosition.x + toolbarPosition.width < toolbarPosition.content - 2 && <ToolbarFade side="right" />}
            </View>
            {keyboardVisible && <BarAction label="收起键盘" icon={KeyboardOff} onPress={() => {
              editor.blur();
              Keyboard.dismiss();
            }} />}
          </Animated.View>
        )}
      </Animated.View>
      <Sheet
        heightRatio={panel === 'format' ? 0.76 : panel === 'table' ? 0.78 : panel === 'move' ? 0.72 : undefined}
        visible={panel !== null}
        title={
          {
            format: '段落与文字格式',
            history: '历史版本',
            outline: '大纲与反向链接',
            reference: '知识引用',
            insert: '插入内容',
            more: '更多',
            export: '分享与导出',
            link: '链接',
            table: '表格',
            move: '移动文档',
            tags: '编辑标签',
            code: '代码语言',
            image: '图片操作',
          }[panel ?? 'more']
        }
        onBack={panel === 'export' || panel === 'move' ? () => setPanel('more') : undefined}
        onClose={closePanel}
      >
        {(dismiss) => (
          <>
            {panel === 'format' && format && (
              <NoteFormatPanel current={format} apply={(action, value) => perform(() => command(action, value))}/>
            )}
            {panel === 'image' && (
              <>
                <Button
                  onPress={() =>
                    perform(async () => {
                      if (imageAsset.current) {
                        setPreview(await new AssetRepository(repo.db).dataUrl(imageAsset.current));
                        setPanel(null);
                      }
                    })
                  }
                >
                  预览原图
                </Button>
                <Button
                  onPress={() =>
                    dismiss(() => {
                      setPanel(null);
                      perform(() => pickImage(true));
                    })
                  }
                >
                  替换图片
                </Button>
                <Button
                  danger
                  onPress={() =>
                    perform(async () => {
                      await adapter.execute('deleteImage', { from: imagePosition.current });
                      setPanel(null);
                    })
                  }
                >
                  删除图片
                </Button>
              </>
            )}
            {panel === 'export' && (
              <>
                {(['markdown', 'pdf', 'html'] as const).map((format) => (
                  <Button
                    key={format}
                    onPress={() =>
                      perform(async () => {
                        if (actionLock.current) return;
                        actionLock.current = true;
                        try {
                          await autosave.current?.flush();
                          const result =
                            format === 'markdown'
                              ? await new MarkdownService(repo).exportDocuments([initial.id])
                              : await new ReadableExportService(repo).export(format, [initial.id]);
                          setPanel(null);
                          if (result.warnings.length) message(result.warnings.join('\n'));
                        } finally {
                          actionLock.current = false;
                        }
                      })
                    }
                  >
                    导出为 {format.toUpperCase()}
                  </Button>
                ))}
              </>
            )}
            {panel === 'outline' && (
              <Outline
                id={initial.id}
                published={!editing && hasPublished}
                close={closePanel}
                jump={(block) =>
                  dismiss(() => {
                    closePanel();
                    perform(async () => {
                      const active = editing ? adapter : readerAdapter.current;
                      if (active) await active.execute('jumpBlock', { value: block });
                    });
                  })
                }
              />
            )}
            {panel === 'history' && (
              <History
                id={initial.id}
                current={revision.current}
                restore={async (row, content) => {
                  if (actionLock.current) return;
                  actionLock.current = true;
                  try {
                    await autosave.current?.flush();
                    revision.current = await repo.save(initial.id, revision.current, row.title, content);
                    closePanel();
                    notifyDataChanged();
                    notify('已恢复为新草稿，发布版本保持不变');
                  } finally {
                    actionLock.current = false;
                  }
                }}
              />
            )}
            {panel === 'insert' && (
              <>
                <Button onPress={() => openPanel('reference')}>知识引用</Button>
                <Button
                  onPress={() =>
                    dismiss(() => {
                      closePanel();
                      perform(() => pickImage());
                    })
                  }
                >
                  图片
                </Button>
                <Button onPress={() => openPanel('code')}>代码块</Button>
                <Button onPress={() => openPanel('link')}>链接</Button>
                {(['taskList', 'blockquote', 'divider'] as const).map((action, i) => (
                  <Button
                    key={action}
                    onPress={() =>
                      dismiss(() => {
                        closePanel();
                        perform(() => command(action));
                      })
                    }
                  >
                    {['任务列表', '引用', '分割线'][i]}
                  </Button>
                ))}
              </>
            )}
            {panel === 'reference' && (
              <ReferencePicker
                id={initial.id}
                insert={(v) =>
                  dismiss(() => {
                    setPanel(null);
                    perform(() => command('insertReference', v));
                  })
                }
              />
            )}
            {panel === 'more' && (
              <>
                <SheetAction icon="tag" title="笔记标签" onPress={() => openPanel('tags')} />
                {editing && <SheetAction
                  icon="list"
                  title="大纲与反向链接"
                  onPress={() =>
                    perform(async () => {
                      await autosave.current?.flush();
                      openPanel('outline');
                    })
                  }
                />}
                <SheetAction
                  icon="clock"
                  title="历史版本"
                  onPress={() =>
                    perform(async () => {
                      await autosave.current?.flush();
                      openPanel('history');
                    })
                  }
                />
                {editing && <SheetAction icon="plus" title="插入内容" onPress={() => openPanel('insert')} />}
                {metadata.presentation === 'note' && (
                  <SheetAction
                    plain
                    icon="folder"
                    title="移动到知识库"
                      onPress={() => openPanel('move')}
                  />
                )}
                {editing && <SheetAction
                  plain
                  icon="check"
                  title="保存为草稿"
                  onPress={() =>
                    perform(async () => {
                      await autosave.current?.flush();
                      dismiss(() => {
                        setPanel(null);
                        void closeEdit(() => notify('草稿已保存到本机'));
                      });
                    })
                  }
                />}
                <SheetAction
                  plain
                  icon="export"
                  title="分享与导出"
                  onPress={() => openPanel('export')}
                />
                <SheetAction
                  plain
                  icon="close"
                  title={`删除${kindLabel}`}
                  danger
                  onPress={() =>
                    dismiss(() => {
                      setPanel(null);
                      setConfirm({
                        title: `删除${kindLabel}？`,
                        message: '删除后可在回收站恢复。',
                        onConfirm: () =>
                          perform(async () => {
                            await autosave.current?.flush();
                            await repo.trashDocument(initial.id);
                            setLeaving(true);
                            disablePrevention();
                            navigateBack();
                            notify(`已删除${kindLabel}`, async () => {
                              await repo.restoreDocument(initial.id);
                            });
                          }),
                      });
                    })
                  }
                />
              </>
            )}
            {panel === 'link' && (
              <>
                <Field placeholder="https://example.com" value={value} onChangeText={setValue} />
                <Button
                  onPress={() =>
                    dismiss(() => {
                      setPanel(null);
                      perform(() => command('link', value));
                    })
                  }
                >
                  应用链接
                </Button>
                <Button
                  onPress={() =>
                    dismiss(() => {
                      setPanel(null);
                      perform(() => command('link', ''));
                    })
                  }
                >
                  移除链接
                </Button>
              </>
            )}
            {panel === 'code' && (
              <>
                <Field placeholder="语言标记，如 typescript" value={value} onChangeText={setValue} />
                <Button
                  onPress={() =>
                    dismiss(() => {
                      setPanel(null);
                      perform(() => command('codeBlock', value));
                    })
                  }
                >
                  切换代码块
                </Button>
              </>
            )}
            {panel === 'table' && (
              <>
                {!!tableError && (
                  <Text accessibilityLiveRegion="polite" style={{ color: c.danger }}>
                    {tableError}
                  </Text>
                )}
                {tableState && (
                  <>
                    <Text style={{ color: c.muted, fontSize: 12 }}>
                      选择起止行或列，可连续多选；点击单元格可直接编辑内容。
                    </Text>
                    {(['row', 'column'] as const).map((axis) => (
                      <View key={axis} style={{ gap: 8, marginTop: 12 }}>
                        <Text style={{ color: c.text }}>{axis === 'row' ? '行' : '列'}</Text>
                        <ScrollView horizontal keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 6 }}>
                          {Array.from({ length: axis === 'row' ? tableState.rows : tableState.cols }, (_, index) => {
                            const selected =
                              tableRange?.axis === axis && index >= tableRange.start && index <= tableRange.end;
                            return (
                              <Pressable
                                key={index}
                                disabled={tableBusy}
                                accessibilityRole="button"
                                accessibilityState={{ selected, disabled: tableBusy }}
                                accessibilityLabel={`选择第${index + 1}${axis === 'row' ? '行' : '列'}`}
                                onPress={() => selectTableAxis(axis, index)}
                                style={{
                                  minWidth: 40,
                                  height: 40,
                                  paddingHorizontal: 10,
                                  borderRadius: 10,
                                  borderWidth: 1,
                                  borderColor: selected ? c.accent : c.line,
                                  backgroundColor: selected ? c.soft : c.surface,
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                <Text style={{ color: c.text }}>{index + 1}</Text>
                              </Pressable>
                            );
                          })}
                        </ScrollView>
                      </View>
                    ))}
                    <Button disabled={tableBusy || !tableState.canMerge} onPress={() => void tableAction('mergeCells')}>
                      合并所选单元格
                    </Button>
                    <Button disabled={tableBusy || !tableState.canSplit} onPress={() => void tableAction('splitCell')}>
                      拆分单元格
                    </Button>
                    <Button
                      disabled={tableBusy || tableState.selection === 'cell'}
                      onPress={() => void tableAction('clearCells')}
                    >
                      清空所选内容
                    </Button>
                  </>
                )}
                {(
                  [
                    ['在上方插入行', 'addRowBefore'],
                    ['在下方插入行', 'addRow'],
                    ['删除所选行', 'deleteRow'],
                    ['在左侧插入列', 'addColumnBefore'],
                    ['在右侧插入列', 'addColumn'],
                    ['删除所选列', 'deleteColumn'],
                    ['切换表头', 'header'],
                  ] as [string, EditorCommand][]
                ).map(([label, action]) => (
                  <Button key={action} disabled={tableBusy || !tableState} onPress={() => void tableAction(action)}>
                    {label}
                  </Button>
                ))}
                <Button
                  disabled={tableBusy || !tableState}
                  onPress={() =>
                    dismiss(() => {
                      setPanel(null);
                      void tableAction('afterTable');
                    })
                  }
                >
                  在表格后继续编辑
                </Button>
                <Button
                  danger
                  disabled={tableBusy || !tableState}
                  onPress={() =>
                    dismiss(() => {
                      setPanel(null);
                      void tableAction('deleteTable');
                    })
                  }
                >
                  删除整个表格
                </Button>
              </>
            )}
            {panel === 'tags' && (
              <>
                <Field placeholder="标签，用逗号分隔" value={value} onChangeText={setValue} />
                <Button
                  onPress={() =>
                    perform(async () => {
                      const tags = value
                        .split(/[,，]/)
                        .map((x) => x.trim())
                        .filter(Boolean);
                      await repo.metadata(initial.id, { tags });
                      notify('标签已保存');
                      setMetadata((d) => ({ ...d, tags }));
                      setPanel(null);
                    })
                  }
                >
                  保存标签
                </Button>
              </>
            )}
            {panel === 'move' &&
              extras.data?.directories.map(({ library, entries }) => (
                <View key={library.id} style={{ gap: 6 }}>
                  <Button leading={<LibraryMark id={library.id} value={library.cover} size={22}/> }
                    onPress={() =>
                      perform(async () => {
                        await autosave.current?.flush();
                        await repo.moveDocument(initial.id, library.id);
                        notify('笔记已移动');
                        setMetadata((d) => ({ ...d, knowledgeBaseId: library.id }));
                        setPanel(null);
                      })
                    }
                  >
                    {library.name}
                  </Button>
                  {entries
                    .filter((e) => !e.documentId)
                    .map((group) => (
                      <Button
                        key={group.id}
                        subtle
                        onPress={() =>
                          perform(async () => {
                            await autosave.current?.flush();
                            await repo.moveDocument(initial.id, library.id, group.id);
                            notify('笔记已移动');
                            setMetadata((d) => ({ ...d, knowledgeBaseId: library.id }));
                            setPanel(null);
                          })
                        }
                      >
                        ↳ {group.name}
                      </Button>
                    ))}
                </View>
              ))}
          </>
        )}
      </Sheet>
      {confirm && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}
      <Modal visible={preview !== null} onRequestClose={() => setPreview(null)} transparent>
        <View style={{ flex: 1, backgroundColor: '#111', justifyContent: 'center' }}>
          <Image
            accessibilityLabel="笔记图片预览"
            source={preview ? { uri: preview } : undefined}
            resizeMode="contain"
            style={{ width: '100%', height: '80%' }}
          />
          <Button onPress={() => setPreview(null)}>关闭预览</Button>
        </View>
      </Modal>
    </View>
  );
}

function ReaderLayer({
  adapterRef,
  onOutline,
  onReady,
  document,
  draft,
  content,
  title,
  libraryName,
  breadcrumb,
  assets,
  viewState,
  onEdit,
  onMore,
  onImage,
}: {
  adapterRef: React.RefObject<EditorAdapter | null>;
  onOutline(): void;
  onReady(): void;
  document: Document;
  draft: boolean;
  content: ContentEnvelope;
  title: string;
  libraryName: string;
  breadcrumb: string;
  assets: Record<string, string>;
  viewState: { scrollTop?: number };
  onEdit(): void;
  onMore(): void;
  onImage(id: string): void;
}) {
  const { block: targetBlock, edit: targetEdit } = useLocalSearchParams<{ block?: string; edit?: string }>();
  const jumped = useRef(false);
  const c = useTheme(),
    repo = useRepository(),
    insets = useSafeAreaInsets();
  const readerFont = usePreferences((s) => s.readerFont),
    readerLine = usePreferences((s) => s.readerLine);
  const [readerTitleHidden, setReaderTitleHidden] = useState(false);
  const [painted, setPainted] = useState(false),
    [readFailure, setReadFailure] = useState(''),
    paintedRef = useRef(false);
  const readable = useMemo(() => canEdit(content), [content]);
  const config = useMemo(
    () => [
      ...TenTapStartKit.filter((b) => b.name !== 'image'),
      ShiyeBridge.configureExtension({
        assets,
        dark: c.dark,
        viewState,
        presentation: {
          reading: true,
          tags: document.tags,
          documentId: document.id,
          title,
          breadcrumb,
          dark: c.dark,
          updatedAt: document.updatedAt,
          fontSize: { small: 13, standard: 15, large: 18 }[readerFont],
          lineHeight: { compact: 1.7, comfortable: 2.05, loose: 2.35 }[readerLine],
        },
      }),
    ],
    [],
  );
  const reader = useEditorBridge({
    initialContent: readable ? content.payload : '<p>此内容需要更新版本的浮光笔记才能打开。原始载荷已保留。</p>',
    // Pin the source for this editing session to preserve unsaved edits and undo.
    customSource: useRef(editorHtml[usePreferences.getState().fontPlan]).current,
    webviewBaseURL: Platform.OS === 'android' ? 'file:///android_asset/' : undefined,
    editable: false,
    bridgeExtensions: config,
    mergeStyles: true,
    rpcTimeoutMs: 5000,
  });
  const adapter = useMemo(
    () => new EditorAdapter(document.id, reader as typeof reader & ShiyeEditorInstance),
    [reader, document.id],
  );
  useEffect(() => {
    adapterRef.current = adapter;
    return () => {
      adapterRef.current = null;
    };
  }, [adapter, adapterRef]);
  useEffect(() => {
    if (painted || readFailure) onReady();
  }, [painted, readFailure, onReady]);
  const lastScroll = useRef(viewState.scrollTop ?? 0);
  const first = useRef(true),
    readerState = useBridgeState(reader);
  useEffect(() => {
    if (painted && targetBlock && targetEdit !== '1' && !jumped.current) {
      jumped.current = true;
      void adapter.execute('jumpBlock', { value: targetBlock }).catch(message);
    }
  }, [painted, targetBlock]);
  useEffect(() => {
    if (readerState.isReady)
      reader.injectCSS(
        `body { color: ${c.body}; background: ${c.background}; } ${lightArticleCSS(c.lightBackground, c.dark)}`,
        'shiye-reader-theme',
      );
  }, [reader, readerState.isReady, c.body, c.background, c.lightBackground, c.dark]);
  useEffect(() => {
    adapter.activate();
    return () => adapter.dispose();
  }, [adapter]);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let active = true;
    void new AssetRepository(repo.db)
      .resolve(assetIds(content.payload))
      .then(async (resolved) => {
        if (!active) return;
        await adapter.execute('assets', { value: JSON.stringify(resolved) });
        if (active && readable) {
          reader.setContent(content.payload, { emitUpdate: false });
          await adapter.execute('viewState', { value: JSON.stringify({ scrollTop: lastScroll.current }) });
        }
      })
      .catch(message);
    return () => {
      active = false;
    };
  }, [content]);
  useEffect(() => {
    if (!readerState.isReady) return;
    void adapter
      .execute('presentation', {
        value: JSON.stringify({
          reading: true,
          tags: document.tags,
          documentId: document.id,
          title,
          breadcrumb,
          dark: c.dark,
          updatedAt: document.updatedAt,
          fontSize: { small: 13, standard: 15, large: 18 }[readerFont],
          lineHeight: { compact: 1.7, comfortable: 2.05, loose: 2.35 }[readerLine],
        }),
      })
      .catch(() => {});
  }, [adapter, document.tags, title, breadcrumb, content, c.dark, readerFont, readerLine, readerState.isReady]);
  return (
    <View style={{ flex: 1 }}>
      <TopBar
        title={(readerTitleHidden && readable && document.presentation === 'note' ? title || '无标题笔记' : libraryName) + (draft ? ' · 草稿' : '')}
        action={
          <>
            <BarAction label="搜索" icon={Search} onPress={() => router.push('/search')} />
            {painted && readable && <BarAction label="大纲与反向链接" icon={ListTree} onPress={onOutline} />}
            <BarAction label="更多" icon={MoreHorizontal} onPress={onMore} />
          </>
        }
      />
      <View style={{ flex: 1 }}>
        <RichText
          editor={reader}
          style={{ backgroundColor: c.background, opacity: painted ? 1 : 0 }}
          exclusivelyUseCustomOnMessage={false}
          onLoadStart={() => {
            setReaderTitleHidden(false);
            paintedRef.current = false;
            setPainted(false);
            setReadFailure('');
          }}
          onError={(event) => setReadFailure(event.nativeEvent.description)}
          onMessage={(event) => {
            try {
              const data = JSON.parse(event.nativeEvent.data);
              if (handleKnowledgeMessage(data, repo, adapter, document.id)) return;
              if (data.type === 'shiye-file') perform(() => shareAttachment(repo, data.payload));
              if (data.type === 'shiye-title-visible' && adapter.acceptsTitle(data.payload)) {
                setReaderTitleHidden(data.payload.hidden === true);
              }
              if (data.type === 'shiye-reader-ready' && data.payload?.documentId === document.id) {
                paintedRef.current = true;
                setPainted(true);
              }
              if (paintedRef.current && data.type === 'shiye-view' && Number.isFinite(data.payload?.scrollTop)) {
                lastScroll.current = data.payload.scrollTop;
                void repo.saveViewState(document.id, data.payload).catch(() => {});
              }
              if (data.type === 'shiye-image' && typeof data.payload?.assetId === 'string')
                onImage(data.payload.assetId);
              if (data.type === 'shiye-link' && /^(https?:\/\/|mailto:)/i.test(data.payload?.href))
                perform(() => Linking.openURL(data.payload.href));
            } catch {}
          }}
          originWhitelist={['about:blank', 'file:///android_asset/']}
          allowFileAccess={false}
          onShouldStartLoadWithRequest={(request) =>
            request.url === 'file:///android_asset/' ||
            request.url === 'about:blank' ||
            request.url.startsWith('about:blank#')
          }
        />
        {!painted && (
          <View style={StyleSheet.absoluteFill}>
            {readFailure ? (
              <Empty
                title="阅读内容加载失败"
                detail={readFailure}
                action={<Button onPress={() => reader.webviewRef.current?.reload()}>重新加载</Button>}
              />
            ) : (
              <ReadingPlaceholder />
            )}
          </View>
        )}
      </View>
      {painted && readable && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={document.presentation === 'memo' ? '编辑小记' : '编辑笔记'}
          onPress={onEdit}
          style={({ pressed }) => ({
            position: 'absolute', right: 20, bottom: insets.bottom + 20,
            width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center',
            backgroundColor: c.text, opacity: pressed ? 0.8 : 1,
            boxShadow: c.dark ? '0px 4px 14px #0006' : '0px 4px 14px #15181e30',
          })}>
          <SquarePen color={c.background} size={23} strokeWidth={1.9} />
        </Pressable>
      )}
    </View>
  );
}

function ToolbarFade({ side }: { side: 'left' | 'right' }) {
  const c = useTheme(),
    color = c.background;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, [side]: 0, width: 22 }}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={`fade-${side}`} x1={side === 'left' ? '0%' : '100%'} x2={side === 'left' ? '100%' : '0%'}>
            <Stop offset="0" stopColor={color} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#fade-${side})`} />
      </Svg>
    </View>
  );
}
