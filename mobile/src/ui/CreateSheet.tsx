import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { BookOpen, ChevronRight, FilePenLine } from 'lucide-react-native';
import { router } from 'expo-router';
import { LibraryMark } from './Covers';
import { Text } from './Typography';
import { Sheet, SheetFlow, Button, perform } from './components';
import { LibraryComposer } from './Libraries';
import { useTheme } from './theme';
import { defaultLibrary, useEditorPreferences } from './preferences';
import { useQuery, useRepository } from '../storage/hooks';

const choices = [
  { type: 'note', title: '笔记', icon: FilePenLine },
  { type: 'library', title: '知识库', icon: BookOpen },
] as const;

export function CreateSheet({ visible, onClose, libraryId }: { visible: boolean; onClose(): void; libraryId?: string }) {
  const repo = useRepository(), c = useTheme();
  const [mode, setMode] = useState<'choose' | 'library' | 'destination'>('choose');
  const libraries = useQuery(() => repo.libraries(), [repo, visible]);
  const creating = useRef(false);
  const close = () => { setMode('choose'); onClose(); };
  const createNote = (target?: string) => perform(async () => {
    if (creating.current) return;
    creating.current = true;
    try {
      const id = await repo.create('note', target ?? await defaultLibrary(repo));
      close();
      router.push(`/document/${id}?edit=1&new=1`);
    } catch (error) {
      close();
      throw error;
    } finally {
      creating.current = false;
    }
  });

  return (
    <SheetFlow visible={visible} onClose={close}>
      <Sheet visible={visible && mode === 'choose'} appearance="create" title="新建" onClose={close}>
        {(dismiss) => choices.map(({ type, title, icon: Icon }) => (
          <Pressable key={type} accessibilityRole="button" accessibilityLabel={`新建${title}`}
            onPress={() => dismiss(() => {
              if (type === 'library') setMode('library');
              else if (!libraryId && useEditorPreferences.getState().defaultLibrary === 'ask') setMode('destination');
              else createNote(libraryId);
            })}
            style={({ pressed }) => ({
              flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60,
              paddingHorizontal: 8, paddingVertical: 8, borderRadius: 12,
              backgroundColor: pressed ? c.field : 'transparent',
            })}>
            <View style={{ width: 38, height: 38, borderRadius: 11, alignItems: 'center',
              justifyContent: 'center', backgroundColor: type === 'note' ? c.soft : c.field }}>
              <Icon size={21} strokeWidth={1.8} color={type === 'note' ? c.accent : c.text} />
            </View>
            <Text style={{ flex: 1, fontSize: 16, fontWeight: '500', color: c.text }}>{title}</Text>
            <ChevronRight size={17} color={c.muted} />
          </Pressable>
        ))}
      </Sheet>
      <Sheet visible={visible && mode === 'destination'} title="存入知识库" onClose={close}>
        {(dismiss) => (
          <>
            {libraries.data?.map((k) => (
              <Button leading={<LibraryMark id={k.id} value={k.cover} size={22} />} key={k.id}
                onPress={() => dismiss(() => createNote(k.id))}>{k.name}</Button>
            ))}
            {!libraries.data?.length && <Button onPress={() => dismiss(() => createNote('inbox'))}>收件箱</Button>}
          </>
        )}
      </Sheet>
      <LibraryComposer visible={visible && mode === 'library'} onClose={close} />
    </SheetFlow>
  );
}
