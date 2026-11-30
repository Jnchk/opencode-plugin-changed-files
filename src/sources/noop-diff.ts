import type { MountedSession } from "@opencode/plugin/gui"
import type { FileChange, TurnRecord } from "../domain/types"
import type { DiffSource } from "./types"

/** Phase B placeholder: never loads a diff and never issues a request. */
export class NoopDiffSource implements DiffSource {
  async load(_session: MountedSession, _turn: TurnRecord, _signal: AbortSignal): Promise<FileChange[]> {
    return []
  }
}
