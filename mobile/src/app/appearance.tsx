import { preferenceQueue } from '@yumo/core/storage/preferenceQueue.ts'
import { Text } from '../ui/Typography';
import { fontPlans, fontNotice, fontDisclaimer, fontLicenses } from '@yumo/design-tokens/fontPlans.ts';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { SettingsChoice, Switch } from '../ui/Settings';
import { Page, perform } from '../ui/components';
import { useRepository } from '../storage/hooks';
import { usePreferences, useTheme, type AppearancePreferences, type ThemeChoice } from '../ui/theme';

const appearanceWrites = preferenceQueue<AppearancePreferences>(() => {
  const { fontPlan, readerFont, readerLine, showRecent, coverTitle } = usePreferences.getState();
  return { fontPlan, readerFont, readerLine, showRecent, coverTitle };
}, value => usePreferences.setState(value));

const themeWrites = preferenceQueue(
  () => ({ theme: usePreferences.getState().theme }),
  value => usePreferences.setState(value),
);

export default function Appearance() {
  const repo = useRepository(), c = useTheme(), prefs = usePreferences();
  const [license, setLicense] = useState('');
  const chooseTheme = (theme: ThemeChoice) =>
    perform(() => themeWrites.update({ theme }, value => repo.setPreference('theme', value.theme)));
  const update = (change: Partial<AppearancePreferences>) =>
    perform(() => appearanceWrites.update(change, value => repo.setPreference('appearance', value)));
  const title = (text: string) => <Text style={{ color: c.muted, fontSize: 13, fontWeight: '500', marginHorizontal: 0, marginTop: 22, marginBottom: 8 }}>{text}</Text>;
  const card = { backgroundColor: c.background, borderRadius: 10, overflow: 'hidden' as const };
  const line = { flexDirection: 'row' as const, alignItems: 'center' as const, minHeight: 54, paddingHorizontal: 16 };
  const border = { borderTopWidth: 1, borderColor: c.mix('#0000000d', '#ffffff11') };
  return <Page back title="外观与主题" contentStyle={{ gap: 0, paddingHorizontal: 20 }}>
    {title('主题')}
    {([['light', '浅色'], ['dark', '深色'], ['system', '跟随系统']] as const).map(([value, label]) => (
      <SettingsChoice key={value} title={label} selected={prefs.theme === value} onPress={() => chooseTheme(value)} />
    ))}
    {title('字体')}
    <View style={card}>
      {fontPlans.map((plan, index) => {
        const checked = prefs.fontPlan === plan.id;
        return <Pressable key={plan.id} accessibilityRole="radio" accessibilityState={{ checked }}
          onPress={() => !checked && update({ fontPlan: plan.id })} style={[line, index ? border : {}, { paddingVertical: 12 }]}>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ fontFamily: index ? 'SourceRegular' : 'HarmonyRegular', color: c.text }}>{plan.label}</Text>
            <Text style={{ color: c.muted, fontSize: 12, fontFamily: index ? 'Inter' : 'HarmonyRegular' }}>{plan.description}</Text>
          </View>
          <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 1.5, borderColor: checked ? c.accent : c.muted, alignItems: 'center', justifyContent: 'center' }}>
            {checked && <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent }} />}
          </View>
        </Pressable>;
      })}
      <View style={[border, { padding: 16, gap: 8 }]}>
        <Text style={{ color: c.text, fontWeight: '600', lineHeight: 21 }}>{fontNotice}</Text>
        <Text style={{ color: c.muted, fontSize: 12, lineHeight: 19 }}>两套方案的代码字体均为 JetBrains Mono。{fontDisclaimer}</Text>
        <Text style={{ color: c.text }}>字体许可协议与免责声明</Text>
        {Object.entries(fontLicenses).map(([name, text]) => <View key={name}>
          <Pressable accessibilityRole="button" accessibilityState={{ expanded: license === name }}
            style={{ minHeight: 44, justifyContent: 'center' }} onPress={() => setLicense(license === name ? '' : name)}>
            <Text style={{ color: c.text }}>{license === name ? '−' : '＋'}  {name}</Text>
          </Pressable>
          {license === name && <Text style={{ color: c.muted, fontSize: 12, lineHeight: 19 }}>{text}</Text>}
        </View>)}
      </View>
    </View>
    {title('阅读')}<View style={card}>
      <View style={line}><Text style={{ color: c.text, fontSize: 14, flex: 1 }}>正文字号</Text><View style={{ flexDirection: 'row', backgroundColor: c.mix('#efefed', '#3b3b3b'), borderRadius: 11, padding: 3 }}>{([{ value: 'small', label: '小' }, { value: 'standard', label: '标准' }, { value: 'large', label: '大' }] as const).map(item => <Pressable key={item.value} onPress={() => update({ readerFont: item.value })} style={{ height: 28, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 8, backgroundColor: prefs.readerFont === item.value ? c.mix('#fff', '#2e2e2e') : 'transparent' }}><Text style={{ fontSize: 12, color: prefs.readerFont === item.value ? c.text : c.muted }}>{item.label}</Text></Pressable>)}</View></View>
      <View style={[line, border]}><Text style={{ color: c.text, fontSize: 14, flex: 1 }}>行间距</Text><View style={{ flexDirection: 'row', backgroundColor: c.mix('#efefed', '#3b3b3b'), borderRadius: 11, padding: 3 }}>{([{ value: 'compact', label: '紧凑' }, { value: 'comfortable', label: '舒适' }, { value: 'loose', label: '宽松' }] as const).map(item => <Pressable key={item.value} onPress={() => update({ readerLine: item.value })} style={{ height: 28, justifyContent: 'center', paddingHorizontal: 11, borderRadius: 8, backgroundColor: prefs.readerLine === item.value ? c.mix('#fff', '#2e2e2e') : 'transparent' }}><Text style={{ fontSize: 12, color: prefs.readerLine === item.value ? c.text : c.muted }}>{item.label}</Text></Pressable>)}</View></View>
    </View>
    {title('知识库')}<View style={card}>
      <View style={line}><Text style={{ color: c.text, fontSize: 14, flex: 1 }}>显示最近文档快捷入口</Text><Switch accessibilityLabel="显示最近文档快捷入口" value={prefs.showRecent} onValueChange={value => update({ showRecent: value })} trackColor={{ false: c.mix('#dcdcd9', '#4a4a4a'), true: c.mix('#2f3134', '#e6e6e3') }} thumbColor={c.dark && prefs.showRecent ? '#18191b' : '#fff'} /></View>
    </View>
  </Page>;
}
