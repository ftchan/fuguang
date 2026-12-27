# 浮光笔记

浮光笔记支持 Windows、macOS 和 Android。笔记保存在本地，可离线编辑，也可自行配置 S3 或 WebDAV 同步。

## 下载 1.0.0

[官网下载（默认使用 GH-Proxy 加速）](https://note.shikarin.cn/) · [GitHub Release 直连](https://github.com/ftchan/fuguang/releases/tag/v1.0.0) · [SHA-256 校验值](website/SHA256SUMS.txt)

| 安装包 | 系统要求 |
| --- | --- |
| [Windows](https://gh-proxy.org/https://github.com/ftchan/fuguang/releases/download/v1.0.0/Fuguang-1.0.0-Windows-x64.exe) | x64 |
| [macOS](https://gh-proxy.org/https://github.com/ftchan/fuguang/releases/download/v1.0.0/Fuguang-1.0.0-macOS-arm64.dmg) | Apple 芯片，macOS 12 及以上 |
| [Android](https://gh-proxy.org/https://github.com/ftchan/fuguang/releases/download/v1.0.0/Fuguang-1.0.0-Android.apk) | ARM64，Android 10 及以上，构建 3 |

桌面版未使用发行证书签名，macOS 版未经 Apple 公证。Android 调试版与正式版签名不同，卸载前请导出并核实备份。

## 手动打包

打开 [Package clients](https://github.com/ftchan/fuguang/actions/workflows/package.yml)，点击 **Run workflow**。默认同时打包三端，也可以只选一个平台。勾选预览版后，安装包名会带有 `-preview`。应用 ID 和数据目录不变，安装前请备份。正式版请取消勾选。

工作流只上传 Actions 构建产物，保留 14 天。下载并解压后，Windows 和 macOS 可直接取出 EXE 和 DMG。Android ARM64 生成未签名 APK，需要由维护者在本机运行以下命令，签名配置见[移动端说明](mobile/README.md#android-正式版)。

```sh
bash mobile/scripts/sign-android.sh ~/Downloads/Fuguang-1.0.0-preview-Android-unsigned.apk
```

签名后文件名会去掉 `-unsigned`。发布前确认应用版本一致、Android 的 versionCode 已递增，并重新计算签名后安装包的 SHA-256。维护者手动创建 GitHub Release 和更新官网。工作流不会发布或部署，也不需要签名密钥、个人令牌或服务器凭据。

## 项目结构

| 目录 | 内容 |
| --- | --- |
| `mobile/` | Expo / React Native Android，保留现有版本 |
| `desktop/` | React / Vite / Tauri 2，macOS arm64 与 Windows x64 |
| `packages/design-tokens/` | 明暗语义颜色、本地字体、品牌资产与字体许可证 |
| `packages/core/` | 正文 / 知识库模型、仓储、迁移、备份快照、平台接口 |
| `packages/editor-core/` | 正文编辑命令、表格 / 待办规则、阅读渲染辅助 |
| `packages/sync-core/` | S3 / COS / WebDAV provider、合并协议、SQLite 同步存储 |

[浮光笔记 MCP 接入说明](desktop/mcp/README.md)涵盖内置 AI 检索、外部客户端配置与只读范围。

## 开发与构建

在根目录使用 Node.js 24 与 npm。桌面构建还需要 Rust / Cargo / Xcode Command Line Tools；Android 构建需要 JDK 17 与 Android SDK。

```sh
npm install
npm run mobile           # Expo；自动先打包移动端编辑器
npm run desktop          # Tauri 原生桌面开发窗口
npm run editor:bundle    # 移动端离线编辑器
npm run typecheck        # mobile / editor-web / desktop
npm run desktop:build    # macOS 本机架构 app + dmg
npm run test:interop     # 两端适配器、备份与事务检查
npm run test:native      # Rust 原生命令定向检查
```

`npm run desktop:web` 仅启动 Vite。正式业务必须在 Tauri 窗口运行，浏览器页面不伪装本地存储能力。安装与锁文件统一放在根目录，不再维护端侧 npm 锁文件。React / React DOM 固定 19.3.0，避免多实例 Hooks 错误；不要随意移除 TenTap 的 ProseMirror 别名。

Android 正式版见[签名与打包说明](mobile/README.md#android-正式版)。Windows x64 使用 [NSIS 构建流程](.github/workflows/windows.yml)。macOS 构建结果位于 `desktop/src-tauri/target/release/bundle/`。

## 数据与同步

桌面默认在 macOS 应用数据目录 `com.yumo.notes.desktop` 下保存 `shiye.db`、`assets/` 和恢复前备份。两端数据库独立，通过共同数据格式交换内容，不共用 SQLite 文件。可以用 `YUMO_DATA_DIR=/tmp/your-isolated-directory` 启动桌面可执行文件进行隔离验收。

笔记自动保存草稿，发布才更新阅读版本。小记分栏编辑自动落盘，新建弹窗可显式保存。离开编辑或退出应用前会等待保存；失败时保留界面。未知正文版本只读保留。

在「我的」中配置 S3 / WebDAV，每台设备分别填写。凭据在 macOS Keychain / Android SecureStore，普通数据库和备份不包含密钥。自动同步默认关闭；并发修改保留冲突副本。完整备份可以跨端恢复，恢复前保留安全副本并校验附件，恢复后暂停自动同步。

HTML / Markdown 是可读格式，转换中无法完整表达的内容会提示；完整备份是保留正文结构、历史和附件的恢复方式。PDF 使用 macOS 系统打印对话框中的保存 PDF 功能。

## 许可证

原创代码按 [MIT](LICENSE) 授权。第三方代码、字体、图标与其他素材沿用各自的许可，不纳入本项目的 MIT 授权。

本项目使用 **HarmonyOS Sans**，版权归 Huawei Device Co., Ltd. 所有。请保留[原始字体与许可声明](packages/design-tokens/src/fonts/plans/HarmonyOS-LICENSE.txt)。其他字体授权见[字体目录](packages/design-tokens/src/fonts/plans/)，图标与组件许可见 [Ink](desktop/src/assets/ink/LICENSE)、[Lucide](desktop/src/assets/lucide/LICENSE)、[Noto Emoji](mobile/assets/noto-emoji/LICENSE) 与 [shadcn/ui](desktop/licenses/shadcn-ui-MIT.txt)。
