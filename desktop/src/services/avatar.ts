/** Keep the chosen avatar colour consistent in the profile and its editor. */
export function avatarColorStyle(account: {tone: string; customColor?: string}) {
  if (account.tone !== "custom" || !/^#[\da-f]{6}$/i.test(account.customColor ?? "")) return undefined
  const background = account.customColor!
  const channels = [1, 3, 5].map(start => {
    const value = parseInt(background.slice(start, start + 2), 16) / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
  return {background, color: luminance > 0.179 ? "#111111" : "#ffffff"}
}
