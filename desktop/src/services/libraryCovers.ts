import {coverIcons} from './coverIcons'
import { builtinCoverIds, seasonalCoverIds, type BuiltinCoverId } from '@yumo/core/domain/libraryCover.ts'

const labels: Partial<Record<BuiltinCoverId, string>> = { spring: '春', summer: '夏', autumn: '秋', winter: '冬', 'spring-garden': '春日花园', 'summer-pond': '夏日睡莲', 'autumn-river': '秋日河岸', 'winter-snow': '冬日雪河', mountains: '远山', sailboat: '海帆', moonlight: '月夜', wheat: '麦穗', irises: '鸢尾', woodland: '林径', 'tech-orbit': '轨道', 'tech-circuit': '回路', 'tech-stack': '层叠', 'tech-signal': '频率', 'tech-matrix': '矩阵', 'tech-portal': '界面' }
export const builtinCoverSrc = (id: BuiltinCoverId) => id.startsWith('icon-') ? coverIcons.find(icon=>icon.id===id)!.src : id.startsWith('tech-') ? `/covers/tech/${id}.svg` : `/covers/${(seasonalCoverIds as readonly string[]).includes(id) ? 'seasons' : 'nature'}/${id}.png`
// Keep retired artwork resolvable for libraries that already use it.
const retiredCoverIds = new Set<string>(['spring-garden', 'summer-pond', 'autumn-river', 'winter-snow'])
export const builtinCovers = builtinCoverIds.filter(id => !retiredCoverIds.has(id)).map(id => ({ id, label: labels[id], src: builtinCoverSrc(id), category: id.startsWith('tech-') ? '科技' : (seasonalCoverIds as readonly string[]).includes(id) ? '四季' : '自然' }))
