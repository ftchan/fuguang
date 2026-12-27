import type { BuiltinCoverId } from "@yumo/core/domain/libraryCover.ts"
import { iconSource, inkAsset } from "./ink"

// Preserve the existing cover IDs, order, labels and selection behavior.
const covers = [
  {"id": "icon-target", "label": "目标", "file": "target"},
  {"id": "icon-record", "label": "记录", "file": "book"},
  {"id": "icon-idea", "label": "想法", "file": "lightbulb"},
  {"id": "icon-plan", "label": "计划", "file": "calendar-check"},
  {"id": "icon-research", "label": "研究", "file": "microscope"},
  {"id": "icon-collaboration", "label": "协作", "file": "users"},
  {"id": "icon-route", "label": "路线", "file": "route"},
  {"id": "icon-inspiration", "label": "灵感", "file": "zap"},
  {"id": "icon-development", "label": "开发", "file": "code-xml"},
  {"id": "icon-review", "label": "复盘", "file": "list-restart"},
  {"id": "icon-archive", "label": "资料", "file": "archive"},
  {"id": "icon-learning", "label": "学习", "file": "graduation-cap"},
  {"id": "icon-writing", "label": "写作", "file": "pen-tool"},
  {"id": "icon-experiment", "label": "实验", "file": "flask-conical"},
  {"id": "icon-project", "label": "项目", "file": "briefcase"},
  {"id": "icon-life", "label": "生活", "file": "house"},
  {"id": "icon-milestone", "label": "里程碑", "file": "flag"},
  {"id": "icon-method", "label": "方法", "file": "network"},
  {"id": "icon-finance", "label": "财务", "file": "wallet"},
  {"id": "icon-decision", "label": "决策", "file": "scale"},
  {"id": "icon-security", "label": "安全", "file": "shield-check"},
  {"id": "icon-network", "label": "人脉", "file": "share-2"},
  {"id": "icon-meeting", "label": "会议", "file": "presentation"},
  {"id": "icon-photography", "label": "影像", "file": "camera"},
  {"id": "icon-travel", "label": "旅行", "file": "plane"},
  {"id": "icon-health", "label": "健康", "file": "heart-pulse"},
  {"id": "icon-habit", "label": "习惯", "file": "circle-check"},
  {"id": "icon-time", "label": "时间", "file": "clock"},
  {"id": "icon-product", "label": "产品", "file": "package"},
  {"id": "icon-favorite", "label": "收藏", "file": "star"}
] as const satisfies readonly { id: BuiltinCoverId; label: string; file: string }[]

export const coverIcons = covers.map(item => ({ ...item, src: inkAsset(item.file) }))
export const defaultCoverIcon = coverIcons[1]
export const isInkCover = (id?: string) => !id || id.startsWith("icon-")

// The inbox's existing development slot is rendered as a tray, including in its picker.
export const inboxCoverIcon = { id: "icon-development", label: "收件箱", src: iconSource("inbox") } as const
