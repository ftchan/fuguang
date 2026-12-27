import { globSync, readFileSync, mkdirSync, copyFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const [platform, preview] = process.argv.slice(2)
const version = JSON.parse(readFileSync('desktop/src-tauri/tauri.conf.json')).version
if (!/^\d+\.\d+\.\d+$/.test(version) || version !== JSON.parse(readFileSync('mobile/app.json')).expo.version)
  throw Error('请核对桌面和移动版本号')
if (!['true', 'false'].includes(preview)) throw Error('请选择预览版或正式版')
const [pattern, suffix] = {
  windows: ['desktop/src-tauri/target/release/bundle/nsis/*.exe', 'Windows-x64.exe'],
  macos: ['desktop/src-tauri/target/release/bundle/dmg/*.dmg', 'macOS-arm64.dmg'],
  android: ['mobile/android/app/build/outputs/apk/release/app-release-unsigned.apk', 'Android-unsigned.apk']
}[platform]
const matches = globSync(pattern)
if (matches.length !== 1) throw Error('需要唯一的安装包 ' + pattern)
const name = 'Fuguang-' + version + (preview === 'true' ? '-preview' : '') + '-' + suffix
mkdirSync('installers', {recursive: true})
copyFileSync(matches[0], 'installers/' + name)
console.log(createHash('sha256').update(readFileSync(matches[0])).digest('hex'), name)
