import type { DetailMode, FileChange, TurnRecord } from "../domain/types"

export type Translate = (key: string, params?: Record<string, string | number>) => string
export type Pluralize = (key: string, count: number) => string

export interface FooterViewProps {
  turns: readonly TurnRecord[]
  selected: TurnRecord | undefined
  selectedIndex: number
  files: readonly FileChange[]
  expanded: boolean
  detailMode: DetailMode
  unavailable: boolean
  loading: boolean
  error?: string
  showWhenEmpty: boolean
  sideOpen: boolean
  t: Translate
  plural: Pluralize
  onToggle: () => void
  onPrevious: () => void
  onNext: () => void
  onRetry: () => void
  onReview: () => void
  onFile: (path: string) => void
}

export function formatStats(file: FileChange, t: Translate): string | undefined {
  if (file.binary) return t("footer.binary")
  if (file.additions === undefined && file.deletions === undefined) return undefined
  return t("footer.stats", {
    additions: file.additions ?? 0,
    deletions: file.deletions ?? 0,
  })
}

export function kindLabel(file: FileChange, t: Translate): string {
  switch (file.kind) {
    case "add":
      return t("footer.added")
    case "delete":
      return t("footer.deleted")
    case "modify":
      return t("footer.modified")
    case "rename":
      return t("footer.renamed")
    default:
      return t("footer.unknown")
  }
}
