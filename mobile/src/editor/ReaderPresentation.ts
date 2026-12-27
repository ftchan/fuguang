export type ReaderPresentation = {
  sessionId?: string; revision?: number; tags?:string[];reading?: boolean; memo?: boolean; inlineMemo?: boolean; documentId?: string; title?: string; breadcrumb?: string;
  editingHeader?: boolean; titleDisabled?: boolean; libraryName?: string; statusLabel?: string; showWordCount?: boolean; occludedBottom?: number;
  words?: number; updatedAt?: number; dark?: boolean; fontSize?: number; lineHeight?: number;
};
// TenTap injects this JSON before the web bundle starts. Reading metadata is
// available for the first React commit, rather than a later bridge round-trip.
export function initialReaderPresentation(bridgeConfigMap: string | undefined): ReaderPresentation {
  try {
    const value = JSON.parse(bridgeConfigMap || '{}')?.shiye?.optionsConfig?.presentation;
    return value && typeof value === 'object' ? value : {};
  } catch { return {}; }
}
