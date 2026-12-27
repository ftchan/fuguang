export const coverEmojiIds = ["1f331", "1f33b", "1f338", "1f340", "1f332", "1f30d", "1f319", "2b50", "2600", "1f308", "1f4da", "1f4d6", "1f4a1", "1f3a8", "1f3b5", "1f3af", "1f680", "1f4bb", "1f4f7", "2615", "1f431", "1f436", "1f98a", "1f433", "1f600", "1f603", "1f604", "1f601", "1f606", "1f605", "1f602", "1f923", "1f609", "1f60a", "1f60d", "1f970", "1f618", "1f60e", "1f913", "1f914", "1f917", "1f973", "1f634", "1f62d", "1f47b", "1f916", "1f47d", "1f984", "1f42f", "1f981", "1f43b", "1f43c", "1f428", "1f430", "1f438", "1f435", "1f437", "1f427", "1f424", "1f989", "1f985", "1f98b", "1f41d", "1f41e", "1f422", "1f419", "1f42c", "1f988", "1f41f", "1f980", "1f41a", "1f343", "1f341", "1f342", "1f335", "1f334", "1f337", "1f339", "1f33a", "1f33c", "1f344", "1f33e", "1f33f", "1f31f", "1f31e", "1f31d", "1f30a", "1f30b", "1f525", "1f4a7", "2744", "26a1", "2601", "1f327", "1f34e", "1f34a", "1f34b", "1f349", "1f347", "1f353", "1f352", "1f351", "1f34d", "1f951", "1f955", "1f33d", "1f950", "1f35e", "1f354", "1f355", "1f35f", "1f363", "1f370", "1f366", "1f369", "1f36a", "1f36b", "1f375", "1f37a", "1f377", "1f3c0", "26bd", "1f3be", "1f3c8", "1f3b1", "1f3b2", "1f3ae", "1f3c6", "1f3b8", "1f3b9", "1f3ba", "1f3bb", "1f3a7", "1f3ac", "1f3ad", "1f5bc", "1f3e0", "1f3d5", "1f3d6", "1f3d4", "1f3f0", "1f5fc", "1f5fd", "1f697", "1f6b2", "2708", "1f682", "1f6a2", "1f6f8", "1f5fa", "1f9ed", "1f4dd", "1f4c1", "1f4cc", "1f4ce", "1f4d0", "1f4cf", "1f50d", "1f511", "1f512", "1f4a0", "1f48e", "1f48c", "1f381", "1f388", "1f389", "1f380", "1f514", "1f4e6", "1f4ec", "1f4f1", "1f4fa", "1f4fb", "1f4fd", "1f50b", "1f50c", "1f9ea", "1f9ec", "1f52c", "1f52d", "2699", "1f527", "1f528", "1f9f0", "1f9e9", "1f9f8", "1f9f6", "1f9f5", "1f4aa", "1f44d", "1f44f", "1f64c", "1f91d", "1f64f"] as const;
export const seasonalCoverIds = ['spring', 'summer', 'autumn', 'winter', 'spring-garden', 'summer-pond', 'autumn-river', 'winter-snow'] as const;
export const builtinCoverIds = [...seasonalCoverIds, 'mountains', 'sailboat', 'moonlight', 'wheat', 'irises', 'woodland', 'tech-orbit', 'tech-circuit', 'tech-stack', 'tech-signal', 'tech-matrix', 'tech-portal', 'icon-target', 'icon-record', 'icon-idea', 'icon-plan', 'icon-research', 'icon-collaboration', 'icon-route', 'icon-inspiration', 'icon-development', 'icon-review', 'icon-archive', 'icon-learning', 'icon-writing', 'icon-experiment', 'icon-project', 'icon-life', 'icon-milestone', 'icon-method', 'icon-finance', 'icon-decision', 'icon-security', 'icon-network', 'icon-meeting', 'icon-photography', 'icon-travel', 'icon-health', 'icon-habit', 'icon-time', 'icon-product', 'icon-favorite'] as const;
export type SeasonalCoverId = typeof seasonalCoverIds[number];
export type BuiltinCoverId = typeof builtinCoverIds[number];
const seasonalIds = new Set<string>(builtinCoverIds);
const emojiIds = new Set<string>(coverEmojiIds);
export function isLibraryCover(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const [color, graphic, extra] = value.split('|');
  return /^#[a-f\d]{6}([a-f\d]{2})?$/i.test(color) && extra === undefined &&
    (graphic === undefined || emojiIds.has(graphic) ||
      (graphic.startsWith('image:') && seasonalIds.has(graphic.slice(6))));
}
export function parseLibraryCover(value: string): { color: string; emoji: string | undefined; image?: BuiltinCoverId } {
  if (!isLibraryCover(value)) return { color: '#69b1ff', emoji: undefined };
  const [color, graphic] = value.split('|');
  if (graphic?.startsWith('image:')) return { color, emoji: undefined, image: graphic.slice(6) as BuiltinCoverId };
  return { color, emoji: graphic };
}
export function libraryCover(color: string, emoji?: string, image?: BuiltinCoverId) {
  const graphic = image ? `image:${image}` : emoji;
  const value = graphic ? `${color}|${graphic}` : color;
  if (!isLibraryCover(value)) throw new Error('无效的知识库封面');
  return value;
}
