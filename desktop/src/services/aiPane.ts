export const AI_WIDTH_KEY = "yumo-ai-list-width"
export const AI_MIN_WIDTH = 200
export const AI_DEFAULT_WIDTH = 244

export function aiWidthLimit(available: number) {
  return Math.max(AI_MIN_WIDTH, Math.min(400, Math.floor(available) - 440))
}

export function aiListWidth(requested: number, limit: number) {
  return Math.min(limit, Math.max(AI_MIN_WIDTH, Math.round(Number.isFinite(requested) ? requested : AI_DEFAULT_WIDTH)))
}
