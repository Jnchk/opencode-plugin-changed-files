import type { MountedSession } from "@opencode/plugin/gui"
import { groupTurns, type GroupOptions, type HistoryMessage } from "../domain/turns"
import type { TurnRecord } from "../domain/types"
import type { HistorySource } from "./types"

/**
 * Reads the messages the desktop app already synced for the session, then groups them into turns.
 *
 * The client store is reactive. It normally holds the latest page of messages for a routed session; when it is
 * empty (for example a session opened straight from a link), this asks the server for the sync once.
 */
export class MessageHistorySource implements HistorySource {
  constructor(private readonly options: GroupOptions = {}) {}

  async load(session: MountedSession): Promise<TurnRecord[]> {
    const message = session.server.data.session.message
    let messages = message.list(session.id)

    if (messages.length === 0) {
      try {
        await message.sync(session.id)
      } catch {
        // A failed sync leaves the empty list in place; the footer shows its empty state.
      }
      messages = message.list(session.id)
    }

    return groupTurns(messages as HistoryMessage[], this.options)
  }
}
