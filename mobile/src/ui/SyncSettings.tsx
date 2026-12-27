import { tencentEndpoint, tencentRegion } from '@yumo/sync-core/tencentS3.ts';
import { buildS3Form, restoreS3Form, type S3Mode } from '../sync/s3Form';
import type { S3Config } from '../sync/S3Provider';
import { SyncDetails } from './SyncDetails';
import { upgradeSync, applyPendingSync } from '../sync/SyncService';
import { BackupService } from '../storage/BackupService';
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { usePathname } from 'expo-router';
import { Text, TextInput } from './Typography';
import { Button, Page, perform } from './components';
import { SettingsLine, SettingsSection, SettingsToggle, SettingsChoice } from './Settings';
import { ConfirmDialog, type ConfirmRequest } from './ConfirmDialog';
import { useQuery, useRepository } from '../storage/hooks';
import { useTheme } from './theme';
import { notify } from './notices';
import { cancelSync, createProvider, defaults, forgetConfiguration, loadConfiguration, saveConfiguration, syncNow, useSyncRuntime, type SyncConfiguration, type SyncCredentials, type SyncKind } from '../sync/SyncService';
import { FigmaIcon } from './FigmaIcon';
import { S3ConfigurationError } from '../sync/S3Validation';
import { testConnection } from '../sync/testConnection';

function SyncProgress() {
  const c = useTheme();
  const progress = useSyncRuntime(s => s.progress);
  return <Text accessibilityLiveRegion="polite" style={{ color: c.body, fontSize: 12 }}>{progress}</Text>;
}

export function SyncSettings({ kind }: { kind: SyncKind }) {
  const repo = useRepository(), c = useTheme(), running = useSyncRuntime(s => s.running), pathname = usePathname();
  const query = useQuery(() => loadConfiguration(repo, kind), [repo, kind]);
  const [config, setConfig] = useState<Record<string, any>>(defaults[kind]), [credentials, setCredentials] = useState<Record<string, string>>({});
  const [autoSync, setAutoSync] = useState(false), [showSecrets, setShowSecrets] = useState(false), [busy, setBusy] = useState(false), [test, setTest] = useState('');
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null), lock = useRef(false);
  const [mode, setMode] = useState<S3Mode>('generic');
  const drafts = useRef(new Map<S3Mode, { config: typeof config; credentials: typeof credentials; autoSync: boolean }>());
  const preset = kind === 's3' && mode === 'tencent-s3';
  const region = preset ? tencentRegion(config.region ?? '') : undefined;
  useEffect(() => {
    if (!query.data) return;
    const saved = query.data.configuration;
    const form = saved?.kind === 's3' ? restoreS3Form(saved.config, saved.tencentPreset) : undefined;
    drafts.current.clear();
    setMode(form?.mode ?? 'generic');
    setConfig(form?.config ?? saved?.config ?? defaults[kind]);
    setCredentials(query.data.credentials as unknown as Record<string, string> ?? {});
    setAutoSync(saved?.autoSync ?? false);
    setShowSecrets(false);
  }, [query.data, kind]);
  const switchMode = (next: S3Mode) => {
    if (mode === next) return;
    drafts.current.set(mode, { config, credentials, autoSync });
    const draft = drafts.current.get(next);
    setMode(next);
    setConfig(draft?.config ?? (next === 'generic' ? defaults.s3 : {
      ...defaults.s3, vendor: 'tencent', pathStyle: false, region: '',
    }));
    setCredentials(draft?.credentials ?? {});
    setAutoSync(draft?.autoSync ?? false);
    setShowSecrets(false);
    setTest(''); setFieldErrors({}); setActionError('');
  };
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({}), [actionError, setActionError] = useState('');
  const clearError = (key: string) => { setActionError(''); setFieldErrors(current => { const next = { ...current }; delete next[key]; return next; }); };
  const disabled = busy || running;
  const update = (key: string, value: string | boolean) => { clearError(key); setTest(''); setConfig(current => ({ ...current, [key]: value })); };
  const secret = (key: string, value: string) => { clearError(key); setTest(''); setCredentials(current => ({ ...current, [key]: value })); };
  const value = () => ({
    kind, autoSync, target: '',
    ...(kind === 's3' ? buildS3Form(mode, config as S3Config) : { config }),
  } as SyncConfiguration);
  const run = (action: () => Promise<void>, refresh = true) => perform(async () => {
    if (lock.current || running) return; lock.current = true; setBusy(true);
    let success = false; setActionError(''); setFieldErrors({});
    try { await action(); success = true; } catch (error) { setActionError(error instanceof Error ? error.message : '操作失败，请重试'); if (error instanceof S3ConfigurationError) setFieldErrors(error.issues); throw error; } finally { lock.current = false; setBusy(false); if (refresh && success) query.refresh(); }
  });
  const save = async () => {
    const saved = await saveConfiguration(repo, value(), credentials as unknown as SyncCredentials);
    return saved;
  };
  const field = (label: string, key: string, placeholder: string, sensitive = false, identity = false) => <View key={key} style={{ padding: 14, gap: 8 }}>
    <Text style={{ color: c.text, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    <TextInput accessibilityLabel={label} editable={!disabled} value={sensitive || identity ? credentials[key] ?? '' : String(config[key] ?? '')} onChangeText={text => sensitive || identity ? secret(key, text) : update(key, text)} secureTextEntry={sensitive && !showSecrets} autoCapitalize="none" autoCorrect={false} spellCheck={false} placeholder={placeholder} placeholderTextColor={c.muted} style={{ borderWidth: 1, borderColor: fieldErrors[key] ? c.danger : c.mix('#d8d5cc', '#ffffff24'), borderRadius: 12, backgroundColor: c.field, color: c.text, fontSize: 13, minHeight: 44, paddingHorizontal: 12, paddingVertical: 10 }} />
    {!!fieldErrors[key] && <Text accessibilityLiveRegion="polite" style={{ color: c.danger, fontSize: 11, lineHeight: 18 }}>{fieldErrors[key]}</Text>}
  </View>;
  const status = query.data?.status?.target === query.data?.configuration?.target ? query.data?.status : null;
  const synchronize = () => run(async () => { await save(); await syncNow(repo, kind, pathname); });
  const configured = !!query.data?.configuration;
  const statusLabel = status?.state === 'success' ? '已连接' : configured ? '已配置' : '尚未配置';
  return <Page back title={kind === 's3' ? 'S3 同步' : 'WebDAV 同步'} contentStyle={{ gap: 0, paddingHorizontal: 20 }} overlays={confirm && <ConfirmDialog request={confirm} onClose={() => setConfirm(null)} />}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginTop: 4, padding: 16, borderRadius: 20, backgroundColor: c.surface, boxShadow: '0px 1px 2px #1e1e1c0a' }}>
      <View style={{ width: 46, height: 46, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: status?.state === 'success' ? c.mix('#2f3134', '#e6e6e3') : c.field }}><FigmaIcon name={kind === 's3' ? 'cloud' : 'server'} size={22} color={status?.state === 'success' ? c.mix('#fff', '#18191b') : c.muted} /></View>
      <View style={{ flex: 1, gap: 4 }}><Text style={{ fontSize: 15, fontWeight: '600', color: c.text }}>{statusLabel}</Text>{status && <Text style={{ fontSize: 11, color: status.state === 'success' ? c.muted : c.danger }}>{status.message}</Text>}</View>
      {configured && <Pressable accessibilityRole="button" accessibilityLabel="立即同步" disabled={disabled} onPress={synchronize} style={{ width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: c.field, opacity: disabled ? .4 : 1 }}><FigmaIcon name="refresh" size={18} color={c.icon} /></Pressable>}
    </View>
    {kind === 's3' && <SettingsSection title="S3 类型" footnote={config.vendor === 'tencent' ? '腾讯云使用独立变更记录，原远端数据保留；所有设备需升级到支持此同步方式的版本。' : '通用型服务需通过条件写入检查。'}>
      <SettingsChoice title="通用型（阿里云、七牛云、Cloudflare R2）" selected={mode === 'generic'} disabled={disabled} onPress={() => switchMode('generic')} />
      <SettingsChoice title="腾讯云 COS（S3 兼容）" selected={preset} disabled={disabled} onPress={() => switchMode('tencent-s3')} />
      <SettingsChoice title="腾讯云 COS（手动配置）" selected={mode === 'tencent'} disabled={disabled} onPress={() => switchMode('tencent')} />
    </SettingsSection>}
    <SettingsSection title="服务配置" footnote={preset && !config.endpoint.trim() ? '自定义地址留空时按地域生成。也可在地域栏粘贴不含桶名的 COS 服务地址。' : undefined}>
      {kind === 's3' ? <>
        {preset ? <>
          {field('存储桶地域', 'region', '例如 ap-guangzhou')}
          {field('自定义地址（选填）', 'endpoint', region ? tencentEndpoint(region) : '留空按地域生成，或输入 HTTPS 地址')}
          {!!config.endpoint.trim() && <>
            <SettingsChoice title="服务地址（自动添加桶名）" selected={!config.bucketDomain} disabled={disabled} onPress={() => update('bucketDomain', false)} />
            <SettingsChoice title="已绑定存储桶的地址" selected={!!config.bucketDomain} disabled={disabled} onPress={() => update('bucketDomain', true)} />
          </>}
        </> : <>
          {field('Endpoint', 'endpoint', mode === 'tencent' ? 'https://cos.ap-guangzhou.myqcloud.com' : 'https://s3.example.com')}
          {field('Region', 'region', mode === 'tencent' ? 'ap-guangzhou' : 'us-east-1 / auto')}
        </>}
        {field(mode === 'generic' ? 'Bucket' : '存储桶（含 APPID）', 'bucket', mode === 'generic' ? '存储桶名称' : '例如 notes-1250000000')}
        {field('同步目录', 'prefix', 'shiye-v1')}
      </> : <>{field('WebDAV 地址', 'url', 'https://example.com/dav/已有目录/')}{field('同步目录', 'prefix', 'shiye-v1')}</>}
      {!preset && <SettingsToggle title="允许 HTTP（不加密）" value={!!config.allowHttp} disabled={disabled} onChange={value => update('allowHttp', value)} />}
    </SettingsSection>
    {kind === 's3' && !preset && <SettingsSection title="寻址方式" footnote="Endpoint 填写服务地址，不包含 Bucket；Bucket 单独填写。">
      {config.vendor === 'tencent' ? <SettingsLine title="Virtual-hosted-style（虚拟主机式）" /> : <>
      <SettingsChoice title="Path-style（路径式）" selected={!!config.pathStyle} disabled={disabled} onPress={() => update('pathStyle', true)} />
      <SettingsChoice title="Virtual-hosted-style（虚拟主机式）" selected={!config.pathStyle} disabled={disabled} onPress={() => update('pathStyle', false)} /></>}
    </SettingsSection>}
    <SettingsSection title="访问凭据">
      {kind === 's3' ? <>{field(config.vendor === 'tencent' ? 'SecretId' : 'Access Key ID', 'accessKey', config.vendor === 'tencent' ? '腾讯云 SecretId' : 'Access Key ID', false, true)}{field(config.vendor === 'tencent' ? 'SecretKey' : 'Secret Access Key', 'secretKey', config.vendor === 'tencent' ? '腾讯云 SecretKey' : 'Secret Access Key', true)}{field('Session Token（可选）', 'sessionToken', '临时凭据使用', true)}</> : <>{field('用户名', 'username', 'WebDAV 用户名', false, true)}{field('密码 / 应用密码', 'password', '建议使用应用专用密码', true)}</>}
      <SettingsToggle title="显示凭据" value={showSecrets} onChange={setShowSecrets} disabled={disabled} />
    </SettingsSection>
    <SettingsSection title="同步方式" footnote="仅可使用一种同步服务。保存此配置将切换到当前服务，并关闭另一服务的自动同步；原连接信息保留。">
      <SettingsToggle title="回到前台时自动同步" value={autoSync} disabled={disabled} onChange={setAutoSync} />
    </SettingsSection>
    <View style={{ flexDirection: 'row', gap: 10, marginTop: 24 }}>
      <Pressable accessibilityRole="button" accessibilityLabel="测试连接" disabled={disabled || !query.data} onPress={() => run(async () => { setTest('正在测试…'); try { await testConnection(createProvider(value(), credentials as unknown as SyncCredentials)); setTest(config.vendor === 'tencent' ? '腾讯云独立记录上传、读取与列表检查通过' : '连接与条件写入测试通过'); } catch (error) { setTest(error instanceof Error ? error.message : '连接测试失败'); throw error; } }, false)} style={({ pressed }) => ({ flex: 1, height: 48, borderRadius: 15, borderWidth: 1, borderColor: c.line, backgroundColor: c.mix('#ffffffcc', '#3b3c40'), alignItems: 'center', justifyContent: 'center', opacity: disabled || !query.data ? .45 : pressed ? .7 : 1 })}><Text style={{ color: c.text, fontSize: 14, fontWeight: '600' }}>{busy && test === '正在测试…' ? '正在测试…' : '测试连接'}</Text></Pressable>
      <View style={{ flex: 1.4 }}><Button primary disabled={disabled || !query.data} onPress={() => run(async () => { await save(); notify('同步配置已保存在本机'); })}>保存</Button></View>
    </View>
    <View style={{ gap: 10, marginTop: 12 }}>
      {running && <><SyncProgress /><Button subtle onPress={cancelSync}>停止同步</Button></>}
      {!!actionError && <Text accessibilityLiveRegion="assertive" style={{ color: c.danger, fontSize: 12, lineHeight: 19 }}>{actionError}</Text>}
      {!!test && !actionError && <Text accessibilityLiveRegion="polite" style={{ color: c.body, fontSize: 12 }}>{test}</Text>}
      {!!query.error && <Text style={{ color: c.danger, fontSize: 12 }}>{query.error}</Text>}
      {!!query.data?.configuration && <Button subtle danger disabled={disabled} onPress={() => setConfirm({ title: '移除本机同步配置？', message: '清除本机保存的连接信息和凭据；笔记、备份及服务端数据保留。', confirmLabel: '移除配置', onConfirm: () => run(async () => { await forgetConfiguration(repo, kind); setTest(''); notify('已移除本机配置'); }) })}>移除本机配置</Button>}
    </View>
    <SyncDetails />
    <SettingsSection title="历史增量同步" footnote="所有设备升级后才切换。旧内容和升级备份保留；中断可重试。回退时恢复升级备份并使用新的同步目录。">
      <SettingsLine title="应用已下载内容" onPress={disabled ? undefined : ()=>run(async()=>{await applyPendingSync(repo);})} />
      <SettingsLine title="备份并升级同步格式" onPress={disabled ? undefined : ()=>setConfirm({title:'切换历史增量格式？',message:'请先升级所有设备，并停止其他设备同步。将自动生成长期保留的完整备份，验证新空间后切换；旧客户端会停止写入。',confirmLabel:'其他设备已停止，开始升级',onConfirm:()=>run(async()=>{await save();await upgradeSync(repo,kind,async()=>(await new BackupService(repo).create(true)).uri);notify('增量格式升级完成');})})} />
    </SettingsSection>
  </Page>;
}
