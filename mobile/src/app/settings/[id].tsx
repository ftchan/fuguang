import {SyncDetails} from '../../ui/SyncDetails';
import {syncSelected,applyPendingSync} from '../../sync/SyncService';
import { shareLibraries } from '../../storage/libraryExport';
import { SyncSettings } from '../../ui/SyncSettings';
import { Text, TextInput } from '../../ui/Typography';
import { useRef, useState } from 'react';
import { Image, Pressable, Share, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { ChevronDown, ChevronRight } from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { reloadAppAsync } from 'expo';
import { ConfirmDialog, type ConfirmRequest } from '../../ui/ConfirmDialog';
import Constants from 'expo-constants';
import { useQuery, useRepository } from '../../storage/hooks';
import { ReadableExportService } from '../../storage/ReadableExportService';
import { BackupService } from '../../storage/BackupService';
import { Button, Empty, Page, Sheet, perform } from '../../ui/components';
import { SettingsChoice, SettingsLine, SettingsSection, SettingsToggle } from '../../ui/Settings';
import { useEditorPreferences, updateEditorPreferences } from '../../ui/preferences';
import { usePreferences, useTheme } from '../../ui/theme';
import { notify } from '../../ui/notices';
import licenses from '../../data/licenses.json';
const titles: Record<string, string> = { sync: '同步状态', s3: 'S3 同步', webdav: 'WebDAV 同步', transfer: '导入与导出', backup: '备份与恢复', preferences: '偏好设置', help: '帮助与反馈', about: '关于浮光笔记', developer: '开发者模式' };
const faqs = [
  ['内容保存在哪里？', '笔记、草稿、附件和回收站都保存在本机应用私有目录。卸载应用会清除本地数据，请先导出或备份。'],
  ['自动保存和发布有什么区别？', '编辑内容持续保存为草稿。发布将当前草稿提交为本机阅读版本。启用 S3/WebDAV 后，内容会在你发起同步或回到前台自动同步时上传。返回编辑可继续未发布的草稿。'],
  ['如何恢复删除的内容？', '删除后可点击提示中的撤销，或在“我的 → 回收站”恢复。所属知识库已删除时，应先恢复知识库。永久删除后无法恢复。'],
  ['如何导入与导出？', '导入支持 UTF-8 Markdown 和包含相对路径图片的 ZIP。Markdown 导出用于内容交换；完整本地备份另外保留数据库、历史和附件。'],
  ['小记和笔记有什么区别？', '小记适合随手记录短内容，用半屏面板编辑；笔记适合结构化长文，并归档到知识库目录。'],
];
export default function SettingPage() {
  const { id } = useLocalSearchParams<{ id: string }>(), repo = useRepository(), c = useTheme(), prefs = useEditorPreferences(), theme = usePreferences(s => s.theme);
  const [openFaq, setOpenFaq] = useState<number | null>(null), [feedback, setFeedback] = useState(''), [detail, setDetail] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const lock = useRef(false), backup = new BackupService(repo);
  const query = useQuery(async () => ({ identity: id === 'developer' ? await repo.identity() : null, selectedSync: await repo.selectedSync(), libraries: await repo.libraries(), hidden: await repo.preference('hiddenData', null), backupError: await repo.preference('backupError', ''), autoBackup: await repo.preference('autoBackup', false), lastBackup: await repo.preference('lastBackup', 0), backups: id === 'backup' ? backup.list() : [] }), [repo, id]);
  const run = (action: () => Promise<void>) => perform(async () => { if (lock.current) return; lock.current = true; setBusy(true); try { await action(); } finally { lock.current = false; setBusy(false); query.refresh(); } });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [choosing, setChoosing] = useState(false);
  const [batchFormat, setBatchFormat] = useState<'md'|'html'>('md');
  const [batchProgress, setBatchProgress] = useState('');
  const batch = (ids:string[]|null) => {
    setChoosing(false);
    run(async () => {
      const result = await shareLibraries(repo,ids,batchFormat,setBatchProgress);
      notify(`已生成 ${result.libraries} 个知识库、${result.count} 篇笔记的导出包`);
      if(result.warnings.length){setDetail('report');setFeedback(result.warnings.join('\n'));}
    });
  };
  const update = (patch: Parameters<typeof updateEditorPreferences>[1]) => perform(() => updateEditorPreferences(repo, patch));
  const version = Constants.expoConfig?.version ?? '1.0.0';
  if (id === 's3' || id === 'webdav') return <SyncSettings key={id} kind={id} />;
  return <Page back title={titles[id] ?? '设置'} contentStyle={{ gap: 0, paddingHorizontal: 20 }}>
    {query.error && <Empty title="读取失败" detail={query.error} action={<Button onPress={query.refresh}>重试</Button>} />}
    {id === 'sync' && <SettingsSection title="同步服务" footnote="只能选择一种同步方式。保存另一服务的配置后会切换服务，关闭原服务的自动同步，笔记和连接信息保留。">
      <SettingsLine title="S3 同步" value={query.data?.selectedSync === 's3' ? '当前使用' : '未启用'} onPress={() => router.push('/settings/s3')} />
      <SettingsLine title="WebDAV 同步" value={query.data?.selectedSync === 'webdav' ? '当前使用' : '未启用'} onPress={() => router.push('/settings/webdav')} />
    </SettingsSection>}
    {id==='sync'&&<>
      <SyncDetails/>
      <SettingsSection title="同步操作">
        <SettingsLine title="重试失败任务" onPress={busy||!query.data?.selectedSync?undefined:()=>run(async()=>{await syncSelected(repo,'/settings/sync');query.refresh()})}/>
        <SettingsLine title="应用已下载内容" onPress={busy?undefined:()=>run(async()=>{await applyPendingSync(repo);query.refresh()})}/>
      </SettingsSection>
    </>}
    {id === 'preferences'  && <>
      <SettingsSection title="编辑器">
        <SettingsLine title="自动保存" value="始终开启" />
        <SettingsToggle title="显示字数统计" value={prefs.showWordCount} onChange={showWordCount => update({ showWordCount })} />
        <SettingsToggle title="拼写检查" value={prefs.spellcheck} onChange={spellcheck => update({ spellcheck })} />
        <SettingsToggle title="Markdown 快捷输入" value={prefs.markdownShortcuts} onChange={markdownShortcuts => update({ markdownShortcuts })} />
      </SettingsSection>
      <SettingsSection title="启动">{([{ value: 'index', label: '知识库' }, { value: 'memos', label: '小记' }, { value: 'last', label: '上次浏览的位置' }] as const).map(item => <SettingsChoice key={item.value} title={item.label} selected={prefs.startPage === item.value} onPress={() => update({ startPage: item.value })} />)}</SettingsSection>
      <SettingsSection title="新建笔记默认存入">{query.data?.libraries.map(library => <SettingsChoice key={library.id} title={library.name} selected={prefs.defaultLibrary === library.id} onPress={() => update({ defaultLibrary: library.id })} />)}<SettingsChoice title="每次询问" selected={prefs.defaultLibrary === 'ask'} onPress={() => update({ defaultLibrary: 'ask' })} /></SettingsSection>
      <SettingsSection><SettingsLine title="开发者模式" onPress={()=>router.push('/settings/developer')}/></SettingsSection>
    </>}
    {id === 'transfer' && <>
      <SettingsSection title="批量导出" footnote="ZIP 保留目录、图片和附件，包含未发布的修改。全部知识库包括收件箱，不含小记和回收站。">
        <SettingsChoice title="Markdown" disabled={busy} selected={batchFormat==='md'} onPress={()=>setBatchFormat('md')}/>
        <SettingsChoice title="HTML" disabled={busy} selected={batchFormat==='html'} onPress={()=>setBatchFormat('html')}/>
        <SettingsLine title="按知识库导出" onPress={busy || !query.data?.libraries.length?undefined:()=>setChoosing(true)}/>
        <SettingsLine title="一键导出全部知识库" detail={batchProgress||undefined} onPress={busy || !query.data?.libraries.length?undefined:()=>batch(null)}/>
      </SettingsSection>
      <Sheet title="选择知识库" visible={choosing} onClose={()=>setChoosing(false)}>
        {query.data?.libraries.map(lib=><SettingsToggle key={lib.id} title={lib.name} detail={lib.count+' 篇'} value={selectedIds.includes(lib.id)}
          onChange={checked=>setSelectedIds(prev=>checked?[...prev,lib.id]:prev.filter(id=>id!==lib.id))}/>)}
        <Button primary disabled={!selectedIds.length || busy} onPress={()=>batch(selectedIds)}>导出所选（{selectedIds.length}）</Button>
      </Sheet>
      <SettingsSection title="文档"><SettingsLine title="Markdown 导入与导出" onPress={() => router.push('/markdown')} />{(['pdf', 'html'] as const).map(format => <SettingsLine key={format} title={`导出为 ${format.toUpperCase()}`} onPress={busy ? undefined : () => run(async () => { const result = await new ReadableExportService(repo).export(format); notify(`已生成 ${result.count} 篇文档的 ${format.toUpperCase()}`); if (result.warnings.length) { setDetail('report'); setFeedback(result.warnings.join('\n')); } })} />)}</SettingsSection>
    </>}
    {id === 'backup' && <>
      <SettingsSection title="本地完整备份">
        <SettingsToggle title="使用应用时每日备份" value={query.data?.autoBackup ?? false} disabled={busy || !query.data} onChange={value => run(async () => { await repo.setPreference('autoBackup', value); if (value) await backup.dailyIfEnabled(); })} />
        {!!query.data?.backupError && <SettingsLine title="最近自动备份失败" detail={query.data.backupError} />}
        <SettingsLine title="最近一次备份" detail={query.data?.lastBackup ? new Date(query.data.lastBackup).toLocaleString('zh-CN') : '尚未备份'} />
        <SettingsLine title={busy ? '处理中…' : '立即备份'} onPress={busy ? undefined : () => run(async () => { await backup.create(); notify('本地备份已完成'); })} />
      </SettingsSection>
      <SettingsSection title="恢复"><SettingsLine title="从备份文件恢复" onPress={busy ? undefined : () => run(async () => { const picked = await DocumentPicker.getDocumentAsync({ type: 'application/zip', copyToCacheDirectory: true }); if (picked.canceled) return; const file = new File(picked.assets[0].uri); setConfirm({ icon: 'refresh', destructive: false, title: '恢复此备份？', message: '将替换当前笔记、历史和偏好。恢复前会先备份当前数据，完成后重新加载应用。自动同步会关闭；首次手动同步将保留冲突内容。', confirmLabel: '恢复备份', onConfirm: () => run(async () => { await backup.restore(file); await reloadAppAsync(); }) }); })} /></SettingsSection>
      <SettingsSection title="已保存的备份">{query.data?.backups.map(file => <SettingsLine key={file.uri} title={file.name.replace('shiye-', '').replace('.zip', '')} detail={`${(file.size / 1024 / 1024).toFixed(1)} MB · 点击分享到应用外`} onPress={() => run(() => backup.share(file))} />)}{!query.data?.backups.length && <SettingsLine title="还没有本地备份" />}</SettingsSection>
    </>}
    {id === 'help' && <>
      <SettingsSection title="常见问题">{faqs.map(([question, answer], index) => <View key={question}><Pressable onPress={() => setOpenFaq(current => current === index ? null : index)} accessibilityRole="button" accessibilityState={{ expanded: openFaq === index }} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 54, gap: 12, paddingHorizontal: 16 }}><Text style={{ flex: 1, color: c.text, fontSize: 14 }}>{question}</Text>{openFaq === index ? <ChevronDown size={15} color={c.muted} /> : <ChevronRight size={15} color={c.muted} />}</Pressable>{openFaq === index && <Text style={{ color: c.muted, fontSize: 12, lineHeight: 20.4, paddingHorizontal: 16, paddingBottom: 14, marginTop: -4 }}>{answer}</Text>}</View>)}</SettingsSection>
      <SettingsSection title="意见反馈"><TextInput accessibilityLabel="反馈内容" multiline value={feedback} onChangeText={setFeedback} placeholder="说说你遇到的问题或建议…" placeholderTextColor={c.muted} style={{ padding: 16, minHeight: 140, color: c.text, textAlignVertical: 'top' }} /></SettingsSection>
      <View style={{ marginTop: 16 }}><Button disabled={!feedback.trim() || busy} onPress={() => run(async () => { await Share.share({ title: '浮光笔记反馈', message: `浮光笔记 ${version}\n\n${feedback.trim()}` }); })}>分享反馈</Button></View>
    </>}
    {id === 'about' && <>
      <View style={{ alignItems: 'center', paddingTop: 22, paddingBottom: 6, gap: 6 }}><View style={{ width: 68, height: 68, marginBottom: 8, borderRadius: 20, alignItems: 'center', justifyContent: 'center', boxShadow: c.dark ? '0px 10px 24px #00000066' : '0px 10px 24px #1e1e1c2e' }}><Image accessibilityLabel="浮光笔记 App 图标" source={require('../../../assets/icon.png')} style={{ width: 68, height: 68, borderRadius: 20 }} /></View><Text style={{ fontSize: 19, fontWeight: '700', color: c.text }}>浮光笔记</Text><Text style={{ color: c.mix('#94969a', '#818488'), fontSize: 12 }}>版本 {version} · 本地优先</Text></View>
      <SettingsSection><SettingsLine title="本地数据与隐私说明" onPress={() => setDetail('privacy')} /><SettingsLine title="使用说明" onPress={() => setDetail('terms')} /><SettingsLine title="开源许可" onPress={() => setDetail('licenses')} /><SettingsLine title="开发者模式" onPress={() => router.push('/settings/developer')} /></SettingsSection>
      <Text style={{ color: c.mix('#a5a7aa', '#818488'), fontSize: 11, textAlign: 'center', marginTop: 28 }}>记录，是与未来的自己重逢。</Text>
    </>}
    {id === 'developer' && <>
      <SettingsSection title="本地资料"><SettingsLine title="状态" value="离线使用 · 未登录" /><SettingsLine title="本地标识" detail={query.data?.identity?.id ?? '读取中…'} /><SettingsLine title="本地标识创建" value={query.data?.identity ? new Date(query.data.identity.createdAt).toLocaleDateString('zh-CN') : ''} /></SettingsSection>
      <SettingsSection title="数据"><SettingsToggle title="隐藏现有数据" value={!!query.data?.hidden} disabled={busy} onChange={hidden => run(async () => { await repo.hideExistingData(hidden); notify(hidden ? '已隐藏原有数据' : '已恢复显示原有数据'); })} /></SettingsSection>
      <SettingsSection title="环境"><SettingsLine title="版本" value={version} /><SettingsLine title="主题" value={{ system: '跟随系统', light: '浅色', dark: '深色' }[theme]} /><SettingsLine title="数据状态" value={query.data?.hidden ? '已隐藏原有数据' : '正常'} /><SettingsLine title="创建入门示例" onPress={() => run(async () => { const libraryId = await repo.putLibrary('入门示例'); const documentId = await repo.create('note', libraryId, '从这一页开始', { type: 'richtext', schemaVersion: 1, payload: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '笔记整理完整的思考，小记留住此刻的灵感。所有内容保存在本机。' }] }, { type: 'paragraph', content: [{ type: 'text', text: '草稿自动保存。发布将当前内容提交为本机阅读版本。删除内容可以从回收站恢复。' }] }] } }); await repo.publish(documentId, 1); notify('入门示例已创建'); })} /><SettingsLine title="引用索引" onPress={() => run(async () => { await repo.rebuildReferences(); notify('引用索引已重建'); })} /></SettingsSection>
    </>}
    {confirm && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}
    <Sheet visible={detail !== null} onBack={detail?.startsWith('license:') ? () => setDetail('licenses') : undefined} title={detail?.startsWith('license:') ? detail.slice(8) : detail === 'report' ? '转换报告' : detail === 'licenses' ? '开源许可' : detail === 'privacy' ? '本地数据与隐私说明' : '使用说明'} onClose={() => setDetail(null)}>
      {detail?.startsWith('license:') ? <Text selectable style={{ color: c.body, lineHeight: 22, fontSize: 12 }}>{licenses.find(item => item.name === detail.slice(8))?.text || '请查看软件包随附的许可文件。'}</Text> : detail === 'report' ? <Text selectable style={{ color: c.body, lineHeight: 24 }}>{feedback}</Text> : detail === 'licenses' ? licenses.map(item => <Pressable onPress={() => setDetail(`license:${item.name}`)} key={item.name} style={{ paddingVertical: 10, gap: 4 }}><Text selectable style={{ color: c.text }}>{item.name} {item.version}</Text><Text selectable style={{ color: c.muted, fontSize: 12 }}>{typeof item.license === 'string' ? item.license : JSON.stringify(item.license)}</Text></Pressable>) : <Text selectable style={{ color: c.body, lineHeight: 24 }}>{detail === 'privacy' ? '浮光笔记将笔记、草稿、附件、搜索历史和本地资料保存在本机应用私有目录。不提供账号服务。S3/WebDAV 仅连接你配置的服务；启用后同步内容和附件，访问凭据保存在本机安全存储，不进入备份。自动同步仅在你明确开启后于应用前台运行。选择图片仅用于你发起的插图操作；导入和导出仅处理你选择的文件。系统分享会将所选文件交给你选择的应用。卸载会清除应用内数据，请先将备份分享到应用外。' : '本版本用于本地记录和整理笔记。自动保存保留草稿，发布提交为本机阅读版本。请定期导出或备份重要内容。永久删除不可撤销；Markdown 为内容交换格式，不能恢复全部应用元数据。'}</Text>}
    </Sheet>
  </Page>;
}
