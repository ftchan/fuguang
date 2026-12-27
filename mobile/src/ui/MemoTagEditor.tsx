import { useEffect, useRef, useState, type ElementRef } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { memoTagSuggestions, splitMemoTagInput } from '../domain/memoTags';
import { Text, TextInput } from './Typography';
import { FigmaIcon } from './FigmaIcon';
import { useTheme } from './theme';

type Props = { tags: string[]; allTags: string[]; open: boolean; draft: string; disabled: boolean; onDraft(value: string): void; onAdd(raw: string[]): void; onRemove(tag: string): void; onFocusChange(value: boolean): void };
export function MemoTagEditor({ tags, allTags, open, draft, disabled, onDraft, onAdd, onRemove, onFocusChange }: Props) {
  const c = useTheme(), input = useRef<ElementRef<typeof TextInput>>(null), field = useRef<ElementRef<typeof ScrollView>>(null), [focused, setFocused] = useState(false);
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  const { query, isNew, suggestions } = memoTagSuggestions(allTags, tags, draft);
  if (!open && !tags.length) return null;
  return <View style={{ marginTop: 10, marginBottom: 8 }}>
    <ScrollView ref={field} keyboardShouldPersistTaps="always" nestedScrollEnabled showsVerticalScrollIndicator={false} style={{ maxHeight: 124, ...(open ? { minHeight: 42, borderWidth: 1, borderColor: focused ? c.mix('#bcbec3', '#5a5a5a') : c.line, borderRadius: 14, backgroundColor: focused ? c.mix('#fff', '#2e2e2e') : c.mix('#f4f3ee', '#393939') } : {}) }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, ...(open ? { paddingVertical: 6, paddingHorizontal: 8 } : {}) }} onContentSizeChange={() => { if (open) field.current?.scrollToEnd({ animated: false }); }}>
      {tags.map(tag => <View key={tag} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, height: 28, maxWidth: '100%', paddingLeft: 10, paddingRight: 4, borderRadius: 9, backgroundColor: c.mix('#ededee', '#3c3c3c') }}>
        <Text numberOfLines={1} style={{ flexShrink: 1, color: c.mix('#50535a', '#d0d0d0'), fontSize: 12, fontWeight: '500' }}>#{tag}</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`移除标签 ${tag}`} disabled={disabled} hitSlop={4} onPress={() => onRemove(tag)} style={({ pressed }) => ({ width: 20, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: pressed ? c.mix('#0000000f', '#ffffff14') : 'transparent' })}><FigmaIcon name="close" size={11} color={c.mix('#80838a', '#9a9a9a')} /></Pressable>
      </View>)}
      {open && <TextInput ref={input} accessibilityLabel="添加标签" editable={!disabled} value={draft} placeholder={tags.length ? '' : '添加标签'} placeholderTextColor={c.mix('#a6a8a1', '#707276')} autoCapitalize="none" autoCorrect={false} spellCheck={false} returnKeyType="done" submitBehavior="submit" onFocus={() => { setFocused(true); onFocusChange(true); }} onBlur={() => { setFocused(false); onFocusChange(false); }} onChangeText={value => { const next = splitMemoTagInput(value); if (next.completed.length) onAdd(next.completed); onDraft(next.draft); }} onSubmitEditing={event => { onAdd([event.nativeEvent.text]); onDraft(''); }} onKeyPress={event => { if (event.nativeEvent.key === 'Backspace' && !draft && tags.length) onRemove(tags[tags.length - 1]); }} style={{ flexGrow: 1, minWidth: 80, height: 28, paddingVertical: 0, paddingHorizontal: 4, color: c.text, fontSize: 13 }} />}
    </ScrollView>
    {open && (isNew || suggestions.length > 0) && <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ marginTop: 8 }} contentContainerStyle={{ gap: 6 }}>
      {([...(isNew ? [query] : []), ...suggestions]).map((tag, index) => <Pressable key={tag} accessibilityRole="button" accessibilityLabel={`${isNew && index === 0 ? '创建' : '选择'}标签 ${tag}`} disabled={disabled} onPress={() => { onAdd([tag]); onDraft(''); input.current?.focus(); }} style={({ pressed }) => ({ height: 28, paddingHorizontal: 11, borderWidth: 1, borderStyle: isNew && index === 0 ? 'dashed' : 'solid', borderColor: c.line, borderRadius: 99, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: c.mix('#ffffffb3', '#ffffff0d'), opacity: pressed ? .65 : 1 })}>
        {isNew && index === 0 && <FigmaIcon name="plus" size={12} color={c.mix('#34373c', '#e6e6e3')} />}<Text style={{ color: isNew && index === 0 ? c.mix('#34373c', '#e6e6e3') : c.mix('#5d6065', '#b9bbbe'), fontSize: 12, fontWeight: isNew && index === 0 ? '600' : '400' }}>{isNew && index === 0 ? tag : `#${tag}`}</Text>
      </Pressable>)}
    </ScrollView>}
  </View>;
}
