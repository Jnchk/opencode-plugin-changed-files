import type { MountedSession } from "@opencode/plugin/gui"
import type { FileChange, LiveTurnEvent, TurnRecord } from "../domain/types"

/** Loads the historical ledger from the session's synced messages. */
export interface HistorySource {
  load(session: MountedSession): Promise<TurnRecord[]>
}

/** Subscribes to live step events for one session. */
export interface LiveSource {
  subscribe(session: MountedSession, onEvent: (event: LiveTurnEvent) => void): () => void
}

/** Loads per-turn diff details on demand. Phase B uses `NoopDiffSource`; Phase C uses `SessionDiffSource`. */
export interface DiffSource {
  load(session: MountedSession, turn: TurnRecord, signal: AbortSignal): Promise<FileChange[]>
}
