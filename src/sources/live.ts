import type { MountedSession } from "@opencode/plugin/gui"
import type { LiveTurnEvent } from "../domain/types"
import type { LiveSource } from "./types"

function filesOf(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value.filter((item): item is string => typeof item === "string" && item.length > 0)
}

/**
 * Subscribes to `session.step.ended` and `session.step.failed`.
 *
 * Both events carry `sessionID`, `assistantMessageID`, and optional session-relative `files`. The adapter keeps the
 * field names in one place and hands the store a normalized event.
 */
export class SessionEventLiveSource implements LiveSource {
  subscribe(session: MountedSession, onEvent: (event: LiveTurnEvent) => void): () => void {
    const data = session.server.data

    const handle = (status: LiveTurnEvent["status"]) => (event: {
      created?: number
      data: {
        sessionID: string
        assistantMessageID: string
        files?: readonly string[]
      }
    }) => {
      if (event.data.sessionID !== session.id) return
      onEvent({
        sessionID: event.data.sessionID,
        assistantMessageID: event.data.assistantMessageID,
        status,
        files: filesOf(event.data.files),
        at: event.created ?? Date.now(),
      })
    }

    const offEnded = data.on("session.step.ended", handle("complete"))
    const offFailed = data.on("session.step.failed", handle("failed"))

    return () => {
      offEnded()
      offFailed()
    }
  }
}
