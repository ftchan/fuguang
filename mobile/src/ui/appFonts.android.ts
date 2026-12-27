import { Asset } from 'expo-asset';

// Expo Font accepts asset:/// directly. Mark the bundled file as local so
// Expo Asset never tries to fetch this URI or copy it into its download cache.
function bundledFont(file: string) {
  const uri = 'asset:///fonts/' + file;
  const asset = Asset.fromURI(uri);
  asset.localUri = uri;
  asset.downloaded = true;
  return asset;
}

export const appFonts = {
  HarmonyRegular: bundledFont('Harmony-Regular.ttf'),
  HarmonyMedium: bundledFont('Harmony-Medium.ttf'),
  HarmonyBold: bundledFont('Harmony-Bold.ttf'),
  SourceRegular: bundledFont('Source-Regular.otf'),
  SourceMedium: bundledFont('Source-Medium.otf'),
  SourceBold: bundledFont('Source-Bold.otf'),
  Inter: bundledFont('Inter.ttf'),
};
