#!/usr/bin/env bash
# Only run locally on a trusted APK downloaded from the project's own Actions run.
set -euo pipefail
apk=${1:?请指定 Actions 生成的 Android-unsigned.apk}
[[ -f "$apk" && "$(basename "$apk")" =~ ^Fuguang-[0-9]+\.[0-9]+\.[0-9]+(-preview)?-Android-unsigned\.apk$ ]] || {
  echo "请使用 Actions 原始未签名 APK 文件名" >&2
  exit 1
}
out=${apk%-unsigned.apk}.apk
[[ ! -e "$out" && ! -L "$out" ]] || { echo "目标文件已存在，拒绝覆盖" >&2; exit 1; }
bt="${ANDROID_HOME:-$HOME/Library/Android/sdk}/build-tools/37.0.0"
key="$HOME/.android/fuguang-release"
badging=$("$bt/aapt" dump badging "$apk")
grep -q "^package: name='com.shiye.notes'" <<< "$badging"
grep -Eq "^native-code: 'arm64-v8a' *$" <<< "$badging"
"$bt/zipalign" -c -P 16 4 "$apk"
tmpdir=$(mktemp -d)
trap 'rm -f "$tmpdir/signed.apk"; rmdir "$tmpdir"' EXIT
"$bt/apksigner" sign --ks "$key/fuguang.p12" --ks-pass "file:$key/password" \
  --ks-key-alias fuguang --v4-signing-enabled false --out "$tmpdir/signed.apk" "$apk"
"$bt/apksigner" verify --verbose "$tmpdir/signed.apk"
"$bt/zipalign" -c -P 16 4 "$tmpdir/signed.apk"
mv -n "$tmpdir/signed.apk" "$out"
shasum -a 256 "$out"
