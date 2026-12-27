# 浮光笔记 Android 客户端

[开发约定](AGENTS.md) · [移动端交接](handoff.md) · [仓库交接](../handoff.md) · [设计规范](../design.md)

浮光笔记是本地优先的笔记应用。Android 客户端使用 React Native 0.88、Expo SDK 58、TypeScript、Expo Router 和 HeroUI Native。正文编辑器通过 TenTap 在 WebView 内运行离线 Tiptap，数据保存在 SQLite。

**最低系统为 Android 10（API 29）**。应用包名为 `com.shiye.notes`，npm 工作区名为 `shiye`。依赖版本见 [package.json](package.json)，平台设置见 [app.json](app.json)。

## 页面入口

| 入口 | 主要操作 |
| --- | --- |
| 知识库 | 搜索、新建、查看目录，管理封面、置顶和排序 |
| 最近文档 | 点击知识库页顶部的时钟，查看最近编辑、最近浏览和已置顶笔记，可按知识库筛选。关闭快捷入口后从「更多」进入 |
| 小记 | 快速记录、待办、归档、日期与标签筛选、多选 |
| AI 对话 | 配置模型，选择资料，编辑并发送问题 |
| 我的 | 账号、外观、同步、导入导出和回收站 |

## 首次运行

以下命令从**仓库根目录**执行。当前开发环境使用 Node.js 24、JDK 17 和 Android SDK。准备 Android SDK Platform、Build Tools、Platform Tools，以及模拟器或已授权 USB 调试的手机。原生模块需要 Expo 开发版，Expo Go 无法加载全部功能。

首次检出时安装工作区依赖。以下 Android SDK 路径适用于 macOS 默认安装位置。

```sh
export ANDROID_HOME="$HOME/Library/Android/sdk"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
npm ci
adb devices -l
```

首次安装或原生配置变化时，选择目标设备构建调试版。

```sh
npm run android -w shiye -- --device
```

`preandroid` 和 `prestart` 都会先生成离线编辑器。调试版依赖 Metro，安装后仍需连接开发服务。

## 日常开发

1. 检查 `curl -s http://127.0.0.1:8081/status`。看到 `packager-status:running` 时，确认是本项目的 Metro 并复用。
2. 服务未启动时运行 `npm run mobile`。修改 React Native 页面后使用热更新查看效果。
3. USB 设备无法连接时，用 `adb devices -l` 确认目标，再执行以下命令。把 `SERIAL` 替换为实际序列号。

```sh
adb -s SERIAL reverse tcp:8081 tcp:8081
adb -s SERIAL shell am start -a android.intent.action.VIEW \
  -d 'exp+shiye://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081' com.shiye.notes
```

已运行 Metro 时，若需重新编译原生调试版，可执行 `npm run android -w shiye -- --device --no-bundler`。操作前确认目标设备，避免覆盖其他设备上的安装。

## 检查与资源更新

Android 重新执行 Expo prebuild 后，在仓库根目录运行 `node mobile/scripts/prepare-launcher-icon.mjs` 更新浮光笔记启动图和 nodpi 图标。

| 命令 | 用途 |
| --- | --- |
| `npm run typecheck -w shiye` | 原生端 TypeScript 检查 |
| `npm run typecheck:web -w shiye` | 离线编辑器 TypeScript 检查 |
| `npm run test:mobile` | 检查桌面插画与 Inbox 资源是否同步，再运行移动端测试 |
| `npm run editor:bundle` | 修改 WebView 或共享编辑器代码后生成离线 HTML，完成后重载应用 |
| `npm run sync:ink -w shiye` | 桌面插画或 Inbox 源图变化后重新生成移动端资源 |
| `npm run typecheck` | 同时检查移动端、WebView 和桌面端 |
| `npm run test:interop` | 跨端数据兼容性测试 |

Android WebView 从 APK assets 读取两套方案的 TTF 和 OTF，原生控件通过 Expo Font 加载。字体源文件在[共享字体目录](../packages/design-tokens/src/fonts/plans/)。更换 APK 内字体需重新安装调试版。生成过程见[编辑器脚本](scripts/bundle-editor.mjs)。

## 代码位置

| 目录 | 职责 |
| --- | --- |
| [src/app](src/app/) 和 [src/ui](src/ui/) | 路由、原生页面、组件、主题和动画 |
| [src/domain](src/domain/) 和 [src/storage](src/storage/) | 业务规则、SQLite、草稿、附件、备份和导出 |
| [src/editor](src/editor/) 和 [editor-web](editor-web/) | 原生桥接、自动保存、Tiptap 扩展和 WebView |
| [src/sync](src/sync/) | 移动同步适配、凭据与连接 |
| [packages](../packages/) | 两端共享的数据模型、编辑器规则、同步协议和设计资源 |
| [tests](tests/) 和 [design/validation](design/validation/) | 自动化测试和按工作范围保存的验收记录 |

## 数据与联网边界

- 正文使用带版本的 ProseMirror JSON，保存时校验修订号。附件通过 `assetId` 与 `asset://` 引用，文件按 SHA-256 去重。历史版本保留附件引用。
- 笔记的自动保存草稿和已发布阅读版本相互独立。新建小记和待办临时存入 `editor_drafts`，明确保存才创建记录。已有小记取消编辑不写回。
- [AI 请求](src/domain/chat.ts)使用 HTTPS OpenAI 兼容接口。密钥按接口地址存入 SecureStore，会话和模型设置保存在本机。测试连接会发送测试问题。正式发送包含当前问题、最多 12 轮历史问答和明确选择的资料。
- [关联知识库](src/storage/chat.ts)会读取最近更新的最多 20 篇笔记，可能包含未发布草稿。单个文本附件上限为 80 KB。快捷问题只填入输入框，移动端未连接桌面 MCP。
- 配置 S3 或 WebDAV 前确认目标空间。开发版可写入本机真实数据，备份恢复和同步验收优先使用隔离设备。


## Android 正式版

仅发布 arm64-v8a。原生 UI 通过 asset:///fonts/ 读取与离线 WebView 相同的 8 个字体文件中的 7 个，代码字体由 WebView 使用。Android 的 14 张封面使用等尺寸 WebP（cwebp -q 91 -m 6 -sharp_yuv），其他平台继续使用 PNG。若从旧版增量构建遇到同名 PNG 和 WebP 冲突，将生成目录 `mobile/android/app/build/generated/res/react/release` 移到仓库外再重建。

先在仓库根目录安装依赖。首次检出没有原生目录时，执行 `cd mobile && npx expo prebuild --platform android --no-install`，再回到根目录。下列命令使用 JDK 17、Android SDK 和仓库外已有的发布密钥。升级时递增 app.json 中的 versionCode 并沿用同一密钥。普通 Expo 模板可能默认使用调试签名，勿直接分发。

```sh
set -e
npm run editor:bundle
(cd mobile/android && NODE_ENV=production ./gradlew -PreactNativeArchitectures=arm64-v8a -I ../scripts/release.gradle :app:assembleRelease)
bt="$ANDROID_HOME/build-tools/37.0.0"
key="$HOME/.android/fuguang-release"
out="$HOME/Downloads/Fuguang-$(node -p "require('./mobile/app.json').expo.version")-Android.apk"
"$bt/apksigner" sign --ks "$key/fuguang.p12" --ks-pass "file:$key/password" \
  --ks-key-alias fuguang --v4-signing-enabled false --out "$out" \
  mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk
"$bt/apksigner" verify --verbose --print-certs "$out"
"$bt/zipalign" -c -P 16 4 "$out"
"$bt/aapt" dump badging "$out" | head
```
