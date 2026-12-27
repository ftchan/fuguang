import { useState } from 'react';
import { SvgXml } from 'react-native-svg';
import { sidebarLogo } from '../../ui/sidebarLogo';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useRepository } from '../../storage/hooks';
import { BarAction, Button, Empty, Page, Sheet, SheetAction, styles } from '../../ui/components';
import { History, Plus, MoreHorizontal, Search, ChevronRight } from 'lucide-react-native';
import { usePreferences, useTheme } from '../../ui/theme';
import { LibraryItem, sortLibraries, useLibraryDisplay } from '../../ui/Libraries';
import { CreateSheet } from '../../ui/CreateSheet';
import { Text } from '../../ui/Typography';
import { usePullSync } from '../../ui/SyncFeedback';

export default function Home() {
  const c = useTheme(),
    repo = useRepository(),
    showRecent = usePreferences((s) => s.showRecent);
  const { sort } = useLibraryDisplay();
  const [panel, setPanel] = useState('');
  const { data, error, refresh } = useQuery(() => repo.libraries(), [repo], true);
  const libraries = sortLibraries(data ?? [], sort);
  const close = () => setPanel('');
  return (
    <Page
      title="浮光笔记"
      refreshControl={usePullSync(refresh)}
      contentStyle={{ gap: 0 }}
      header={
        <View style={[styles.header, { minHeight: 56, marginBottom: 8, marginRight: -10, gap: 0 }]}>
          <View style={{ flex: 1, marginLeft: -12 }}>
            <SvgXml xml={sidebarLogo} width={50} height={50} color={c.text} />
          </View>
          {showRecent && <BarAction icon={History} label="最近文档" onPress={() => router.push('/recent')} />}
          <BarAction icon={Plus} label="快速新建" onPress={() => setPanel('create')} />
          <BarAction icon={MoreHorizontal} label="更多" onPress={() => setPanel('more')} />
        </View>
      }
    >
      <Pressable accessibilityRole="button" accessibilityLabel="搜索笔记、小记和知识库"
        onPress={() => router.push('/search')}
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: 9,
          paddingHorizontal: 13,
          minHeight: 44,
          backgroundColor: c.field,
          borderRadius: 10,
          marginBottom: 14,
        }}
      >
        <Search size={19} strokeWidth={1.7} color={c.muted} />
        <Text numberOfLines={1} style={{ flex: 1, color: c.muted, fontSize: 15 }}>搜索笔记、小记和知识库</Text>
      </Pressable>
      {error && <Empty title="读取失败" detail={error} action={<Button onPress={refresh}>重试</Button>} />}
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
        <Text accessibilityRole="header" style={{ flex: 1, color: c.text, fontSize: 18, fontWeight: '600' }}>知识库</Text>
        <Pressable accessibilityRole="button" accessibilityLabel="全部知识库" onPress={() => router.push('/libraries')}
          style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 3, opacity: pressed ? 0.6 : 1 })}>
          <Text style={{ fontSize: 14, color: c.muted }}>全部</Text>
          <ChevronRight size={15} color={c.muted} />
        </Pressable>
      </View>
      {libraries.map((library) => <LibraryItem key={library.id} library={library} />)}
      {data && !data.length && (
        <Empty
          scene="folder"
          title="还没有知识库"
          detail="点击右上角加号，新建知识库。"
        />
      )}
      <CreateSheet visible={panel === 'create'} onClose={close} />
      <Sheet visible={panel === 'more'} title="更多" onClose={close}>
        {(dismiss) => (
          <>
            {!showRecent && <SheetAction icon="clock" title="最近文档"
              onPress={() => dismiss(() => { close(); router.push('/recent'); })} />}
            <SheetAction icon="export" title="导入与导出"
              onPress={() => dismiss(() => { close(); router.push('/settings/transfer'); })} />
            <SheetAction icon="trash" title="回收站"
              onPress={() => dismiss(() => { close(); router.push('/trash'); })} />
          </>
        )}
      </Sheet>
    </Page>
  );
}
