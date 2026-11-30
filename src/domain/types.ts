/**
 * Domain model for the changed-files footer.
 *
 * Everything here is plain data. The UI reads these records through a view model and never talks to an API.
 */

/** A user message id identifies a turn. */
export type TurnKey = string

export type TurnStatus = "pending" | "complete" | "failed"

export type FileChangeKind = "add" | "modify" | "delete" | "rename" | "unknown"

export interface FileChange {
  /** Session-relative path, normalized with forward slashes. */
  path: string
  kind: FileChangeKind
  additions?: number
  deletions?: number
  binary?: boolean
  source: "history" | "live" | "diff"
}

/**
 * Detail is optional from day one. Phase B keeps it `idle` forever; Phase C fills it on demand.
 */
export type DetailState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; files: FileChange[] }
  | { status: "error"; message: string; retryable: boolean }

export interface TurnRecord {
  key: TurnKey
  userMessageID: string
  startedAt: number
  completedAt?: number
  status: TurnStatus
  files: FileChange[]
  detail: DetailState
  unattributed?: boolean
}

/** A live step event normalized by `LiveSource`. */
export interface LiveTurnEvent {
  sessionID: string
  assistantMessageID: string
  status: "complete" | "failed"
  files: readonly string[]
  at: number
}

export type DetailMode = "off" | "onDemand"

export interface PluginConfig {
  detail: DetailMode
  maxTurns: number
  showWhenEmpty: boolean
  autoLoadDetail: boolean
  maxDetailRequests: number
  includeSubagents: boolean
  debug: boolean
}
