import { copyFile, mkdir, rm, readFile, writeFile } from 'node:fs/promises';

// Keep the original full-resolution artwork available to launchers that use
// larger icons. Run again after Expo prebuild regenerates density resources.
const root = new URL('../android/app/src/main/res/', import.meta.url);
await mkdir(new URL('mipmap-nodpi/', root), { recursive: true });
await copyFile(new URL('../assets/icon.png', import.meta.url), new URL('mipmap-nodpi/ic_launcher.png', root));
for (const density of ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi']) {
  for (const extension of ['png', 'webp']) {
    await rm(new URL(`mipmap-${density}/ic_launcher.${extension}`, root), { force: true });
  }
}

// Keep the pre-Android 12 window background centered at a fixed size.
const styles = new URL('values/styles.xml', root);
const xml = await readFile(styles, 'utf8');
if (xml.includes('@drawable/splashscreen_logo') || xml.includes('@drawable/fuguang_splash')) {
  await mkdir(new URL('drawable-nodpi/', root), { recursive: true });
  await copyFile(new URL('../assets/splash-icon.png', import.meta.url), new URL('drawable-nodpi/fuguang_mark.png', root));
  await writeFile(new URL('drawable/fuguang_splash.xml', root), `<layer-list xmlns:android="http://schemas.android.com/apk/res/android">
  <item android:drawable="@color/splashscreen_background" />
  <item android:width="144dp" android:height="144dp" android:gravity="center" android:drawable="@drawable/fuguang_mark" />
</layer-list>
`);
  await writeFile(styles, xml.replace('@drawable/splashscreen_logo', '@drawable/fuguang_splash'));
}
