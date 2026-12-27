import { Text } from './Typography';
import { memo, useEffect, useState, useRef, type ComponentRef, type ReactNode } from 'react';
import { Image, Modal, Pressable, View, Vibration } from 'react-native';
import { ChevronRight, MoreHorizontal, Pin, Check } from 'lucide-react-native';
import { router } from 'expo-router';
import { useTheme } from './theme';
import { AssetRepository } from '../storage/AssetRepository';
import { useRepository } from '../storage/hooks';
import { FigmaIcon } from './FigmaIcon';
import { dateLabel, relativeEditTime } from './components';
import type { MenuAnchor } from './MemoMenu';
import { memoPreview, withoutEmptyTaskTail } from '../domain/memo';
import { extractText, type Document } from '../domain/document';

export function Paper({ document, library }: { document: Pick<Document, 'id' | 'title' | 'updatedAt'>; library?: string; index: number }) {
  const c = useTheme();
  return <Pressable onPress={() => router.push(`/document/${document.id}`)} accessibilityRole="button" accessibilityLabel={`打开笔记：${document.title || '无标题笔记'}`} style={({ pressed }) => ({ width: 156, minHeight: 144, flexShrink: 0, padding: 16, borderWidth: 1, borderColor: c.line, borderRadius: 8, backgroundColor: pressed ? c.field : c.card })}>
    <FigmaIcon name="file" size={20} color={c.icon} />
    <Text numberOfLines={2} style={{ fontSize: 14, fontWeight: '500', lineHeight: 22, color: c.text, marginTop: 12, minHeight: 44 }}>{document.title || '无标题笔记'}</Text>
    <Text numberOfLines={1} style={{ fontSize: 12, lineHeight: 18, color: c.muted, marginTop: 8 }}>{library || relativeEditTime(document.updatedAt)}</Text>
  </Pressable>;
}
export function SettingRow({ label, value, icon, onPress, first = false, disabled = false }: { label: string; value?: string; icon: ReactNode; onPress?(): void; first?: boolean; disabled?: boolean }) {
  const c = useTheme();
  return <Pressable disabled={disabled} accessibilityRole="button" onPress={onPress} style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16 }}>
    {!first && <View style={{ position: 'absolute', left: 60, right: 16, top: 0, height: 1, backgroundColor: c.mix('#0000000d', '#ffffff11') }} />}
    <View style={{ width: 24, height: 32, alignItems: 'center', justifyContent: 'center' }}>{icon}</View><Text style={{ flex: 1, fontSize: 14, fontWeight: '500', color: c.mix('#2b2d30', '#c5c7cb') }}>{label}</Text><Text style={{ fontSize: 12, color: c.muted }}>{value}</Text>{!disabled && <ChevronRight size={15} strokeWidth={1.7} color={c.mix('#bfc0c3', '#818389')} />}
  </Pressable>;
}
export const MemoCard = memo(function MemoCard({ document, selecting = false, selected = false, onSelect, onMore }: { document: Document; selecting?: boolean; selected?: boolean; onSelect(id: string): void; onMore(document: Document, anchor: MenuAnchor): void }) {
  const c = useTheme(), moreButton = useRef<ComponentRef<typeof View>>(null);
  const preview = memoPreview(withoutEmptyTaskTail(document.content.payload)) ||
    (document.content.payload.content?.some(n => n.type === 'image') ? '' : document.title || '还没有内容');
  return <Pressable delayLongPress={450} onLongPress={() => { Vibration.vibrate(10); onSelect(document.id); }} onPress={() => { if (selecting) onSelect(document.id); }} style={({pressed}) => ({
    backgroundColor: selected ? c.soft : pressed ? c.field : c.mix('#f6f6f5', '#272729'),
    borderRadius: 14, paddingHorizontal: 16, paddingTop: 8, paddingBottom: 15,
  })}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 }}>
      {selecting && <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 1.5, borderColor: selected ? c.text : '#c4c5c8', backgroundColor: selected ? c.text : 'transparent', alignItems: 'center', justifyContent: 'center' }}>{selected && <Check size={12} color={c.background} />}</View>}
      <Text style={{ color: c.muted, fontSize: 12 }}>{[new Date(document.updatedAt).getHours(),new Date(document.updatedAt).getMinutes()].map(n=>String(n).padStart(2,'0')).join(':')}</Text>
      {document.pinned && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}><Pin size={10} color="#b48a3c" /><Text style={{ color: '#b48a3c', fontSize: 12 }}>置顶</Text></View>}
      {!selecting && <Pressable ref={moreButton} accessibilityLabel="小记操作" hitSlop={10} onPress={event => { event.stopPropagation(); moreButton.current?.measureInWindow((x, y, width, height) => onMore(document, { x, y, width, height })); }} style={{ marginLeft: 'auto', marginRight: -8, width: 36, height: 34, alignItems: 'center', justifyContent: 'center' }}><MoreHorizontal size={17} color={c.mix('#b2b3ac', '#858585')} /></Pressable>}
    </View>
    {!!preview && <Text style={{ color: c.text, fontSize: 16, lineHeight: 25, marginTop: 2 }}>{preview}</Text>}
    <MemoImages document={document} selecting={selecting} />
    {!!document.tags.length && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 11 }}>{document.tags.map(tag => <Text key={tag} style={{ color: c.body, backgroundColor: c.mix('#eaeae8', '#363639'), borderRadius: 6, paddingHorizontal: 9, paddingVertical: 3, fontSize: 12 }}>#{tag}</Text>)}</View>}
  </Pressable>;
});
export function ResultRow({ document, snippet, detailed = false, onPress }: { document: Document; snippet?: string; detailed?: boolean; onPress?(): void }) {
  const c = useTheme();
  return <Pressable onPress={onPress ?? (() => router.push(`/document/${document.id}`))} style={{ flexDirection: 'row', gap: detailed ? 12 : 8, alignItems: 'center', minHeight: detailed ? 86 : 48, borderBottomWidth: 1, borderColor: c.line }}>
    {detailed && <View style={{ width: 24, height: 38, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center', borderRadius: 12 }}><FigmaIcon name={document.presentation === 'memo' ? 'memo' : 'file'} size={18} color={c.icon} strokeWidth={1.5} /></View>}
    <View style={{ flex: 1, gap: 4 }}><Text numberOfLines={1} style={{ fontSize: 14, fontWeight: detailed ? '600' : '500', color: c.text }}>{document.title || '无标题笔记'}</Text>{detailed && <><Text numberOfLines={1} style={{ fontSize: 13, color: c.body }}>{snippet ?? extractText(document.content.payload)}</Text><Text style={{ color: c.muted, fontSize: 12 }}>{snippet !== undefined ? '已保存草稿 · ' : ''}{dateLabel(document.updatedAt)} · {document.presentation === 'memo' ? '小记' : '笔记'}</Text></>}</View><ChevronRight size={14} color={c.muted} />
  </Pressable>;
}

function MemoImages({ document, selecting }: { document: Document; selecting: boolean }) {
  const repo = useRepository(), [images, setImages] = useState<Record<string, { uri: string; thumbnail: string }>>({}), [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    const ids: string[] = [];
    const collect = (node: typeof document.content.payload) => { if (typeof node.attrs?.assetId === 'string') ids.push(node.attrs.assetId); node.content?.forEach(collect); };
    collect(document.content.payload);
    setImages((prev) => Object.keys(prev).length ? {} : prev); setPreview(null);
    if (!ids.length) return;
    const assets = new AssetRepository(repo.db);
    void (async () => {
      // One decoder at a time per mounted card; canceled cells do not queue more work.
      for (const id of new Set(ids)) {
        if (!active) break;
        try {
          const image = await assets.localImage(id);
          if (active) setImages(previous => ({ ...previous, [id]: image }));
        } catch { /* Preserve broken references in the authoritative content. */ }
      }
    })();
    return () => { active = false; };
  }, [document.id, document.revision, repo]);
  if (!Object.keys(images).length) return null;
  return <><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 }}>{Object.entries(images).map(([id, image]) => <Pressable key={id} disabled={selecting} accessibilityLabel="预览小记图片" onPress={event => { event.stopPropagation(); setPreview(image.uri); }} style={{ width: '30%', aspectRatio: 1 }}><Image source={{ uri: image.thumbnail }} resizeMethod="resize" style={{ width: '100%', height: '100%', borderRadius: 10 }} /></Pressable>)}</View><Modal visible={!!preview} transparent onRequestClose={() => setPreview(null)}><Pressable accessibilityLabel="关闭图片预览" onPress={() => setPreview(null)} style={{ flex: 1, backgroundColor: '#111', justifyContent: 'center' }}><Image source={preview ? { uri: preview } : undefined} resizeMode="contain" style={{ width: '100%', height: '90%' }} /><Text style={{ color: '#fff', textAlign: 'center', padding: 16 }}>点击关闭</Text></Pressable></Modal></>;
}
