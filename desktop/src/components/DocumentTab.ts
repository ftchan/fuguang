import { createContext } from "react"

// Only transient view data lives here. Content always comes from the repository.
export type DocumentPosition = {
  documentId: string
  revision: number
  editing: boolean
  scroll: number
  from: number
  to: number
}
export const DocumentTab = createContext<{
  position?: DocumentPosition
  remember(position: DocumentPosition): void
  rename(title: string): void
} | null>(null)
