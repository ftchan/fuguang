import { EmojiPicker } from '../ui/Libraries';
import { ColorDialog } from '../ui/ColorDialog';
import { FigmaIcon } from '../ui/FigmaIcon';
import { Text, TextInput } from '../ui/Typography';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Palette } from 'lucide-react-native';
import { useQuery, useRepository } from '../storage/hooks';
import { Avatar, avatarTones,defaultTone } from '../ui/Materials';
import { Button, Empty, Page, Sheet, perform } from '../ui/components';
import { SettingsLine, SettingsSection } from '../ui/Settings';
import { usePreferences, useTheme } from '../ui/theme';
import { notify } from '../ui/notices';
const tones = avatarTones;
export default function Account() {
  const repo = useRepository(), c = useTheme(), prefs = usePreferences();
  const query = useQuery(async () => ({ account: await repo.preference('account', { email: '', phone: '', tone: defaultTone, emoji: '' }), documents: await repo.count() }), [repo]);
  const [name, setName] = useState(prefs.name), [emoji, setEmoji] = useState<string | undefined>(), [picker, setPicker] = useState<'emoji' | 'color' | null>(null), [tone, setTone] = useState(defaultTone), [busy, setBusy] = useState(false), lock = useRef(false);
  useEffect(() => { if (query.data) { const a = query.data.account; setEmoji(a.emoji || undefined); setTone(a.tone||defaultTone); } }, [query.data]);
  const valid = !!name.trim();
  const dirty = name.trim() !== prefs.name || (emoji || '') !== (query.data?.account.emoji || '') || tone !== (query.data?.account.tone||defaultTone);
  const save = () => perform(async () => { if (!valid || lock.current) return; lock.current = true; setBusy(true); try {
    await repo.db.withExclusiveTransactionAsync(async tx => { for (const [key, value] of [['name', name.trim()], ['account', { ...query.data?.account, tone, emoji: emoji || '' }]] as const) await tx.runAsync('INSERT INTO preferences VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value', key, JSON.stringify(value)); });
    prefs.setName(name.trim()); query.refresh(); notify('本地资料已保存');
  } finally { lock.current = false; setBusy(false); } });
  const field = (label: string, value: string, set: (v: string) => void, keyboardType: 'default' | 'email-address' | 'phone-pad' = 'default') => <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 16, borderBottomWidth: 0, borderColor: c.line, gap: 12 }}><Text style={{ color: c.mix('#2b2d30', '#c5c7cb'), width: 84 }}>{label}</Text><TextInput accessibilityLabel={label} editable={!busy} value={value} onChangeText={set} keyboardType={keyboardType} autoCapitalize="none" maxLength={label === '昵称' ? 16 : 120} placeholder={label === '昵称' ? '输入昵称' : '选填'} placeholderTextColor={c.mix('#b6b7ba', '#818488')} style={{ flex: 1, minWidth: 0, color: c.text, fontSize: 14, height: 50, textAlign: 'right', paddingVertical: 0 }} /></View>;
  const customTone = !tones.some(item => item.color === tone);
  return <Page overlays={<Sheet visible={picker !== null} title={picker === 'color' ? '自定义头像颜色' : '更换头像'} onClose={() => setPicker(null)}>
    {dismiss => picker === 'color'
      ? <ColorDialog inline value={tone} onClose={() => dismiss(() => setPicker(null))} onChange={color => { setTone(color); dismiss(() => setPicker(null)); }} />
      : <EmojiPicker value={emoji} onChange={setEmoji} clearLabel="清除头像图案" />}
  </Sheet>} back title="个人信息" contentStyle={{ gap: 0, paddingHorizontal: 20 }} action={<Pressable accessibilityRole="button" disabled={!query.data || !valid || !dirty || busy} onPress={save} style={{ paddingVertical: 6, paddingHorizontal: 4, opacity: valid && dirty && !busy ? 1 : .35 }}><Text style={{ color: c.text, fontWeight: '600' }}>保存</Text></Pressable>}>
    {query.error && <Empty title="读取失败" detail={query.error} action={<Button onPress={query.refresh}>重试</Button>} />}
    <View style={{ alignItems: 'center', paddingTop: 10, paddingBottom: 4, gap: 14 }}>
      <View><Avatar emoji={emoji} name={name || '?'} tone={tone} size={84} style={{ boxShadow: c.dark ? '0px 10px 24px #0000004d' : '0px 10px 24px #1e1e1c29' }} /><Pressable accessibilityRole="button" accessibilityLabel="更换头像" onPress={() => setPicker('emoji')} style={{ position: 'absolute', right: -2, bottom: -2, width: 24, height: 24, borderRadius: 7, backgroundColor: c.sheet, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}><FigmaIcon name="edit" size={14} color={c.icon} /></Pressable></View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View accessibilityRole="radiogroup" style={{ flexDirection: 'row', gap: 12 }}>{tones.map(item => <Pressable key={item.color} accessibilityLabel={item.label} accessibilityRole="radio" accessibilityState={{ checked: tone === item.color }} onPress={() => setTone(item.color)} style={{ width: 26, height: 26, borderRadius: 13, transform: [{ scale: tone === item.color ? 1.08 : 1 }], boxShadow: tone === item.color ? `0px 0px 0px 2px ${c.background}, 0px 0px 0px 3.5px ${c.mix('#2f3134', '#e6e6e3')}` : undefined }}><Avatar tone={item.color} size={26} /></Pressable>)}</View>
        <Pressable accessibilityRole="button" accessibilityLabel="自定义头像颜色" accessibilityState={{ selected: customTone }} hitSlop={6} onPress={() => setPicker('color')} style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: customTone ? tone : c.line, backgroundColor: c.field, alignItems: 'center', justifyContent: 'center' }}><Palette size={15} color={c.icon} /></Pressable>
      </View>
    </View>
    <SettingsSection title="基本资料">{field('昵称', name, setName)}</SettingsSection>
    <SettingsSection title="本地资料"><SettingsLine title="当前文档" value={`${query.data?.documents ?? 0} 篇`} /></SettingsSection>
  </Page>;
}
