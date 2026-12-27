import { strToU8, zipSync } from "fflate"
import instructions from "../../../skills/yumo-knowledge-api/SKILL.md?raw"
import connectionGuide from "../../../skills/yumo-knowledge-api/references/connect.md?raw"

// Bundle the two tracked sources only. Client keys and local settings never enter the archive.
export function skillArchive() {
  return zipSync({
    "yumo-knowledge-api/SKILL.md": strToU8(instructions),
    "yumo-knowledge-api/references/connect.md": strToU8(connectionGuide),
  })
}
