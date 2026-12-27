import { parseLibraryCover } from "@yumo/core/domain/libraryCover.ts"
import { defaultCoverIcon, inboxCoverIcon, isInkCover } from "../services/coverIcons"
import { builtinCoverSrc } from "../services/libraryCovers"

// All library entry points use the same graphic. Never rewrite a stored cover.
export function LibraryMark({ id, cover, className, size }: {
  id: string | number
  cover?: string
  className?: string
  size?: number
}) {
  const { image, emoji } = parseLibraryCover(cover ?? "")
  if (emoji) return <span aria-hidden="true" className={`library-emoji ${className ?? ""}`}>{String.fromCodePoint(parseInt(emoji, 16))}</span>
  const src = id === "inbox" && (!image || image === inboxCoverIcon.id)
    ? inboxCoverIcon.src
    : image ? builtinCoverSrc(image) : defaultCoverIcon.src
  if (isInkCover(image)) {
    return <span aria-hidden="true" className={`design-icon-mask library-mark-ink ${className ?? ""}`}
      style={{ width: size, height: size, flexShrink: 0, maskImage: `url("${src}")` }}/>
  }
  return <img className={className} src={src} width={size} height={size} alt=""/>
}
