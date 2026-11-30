import type { MountedSession } from "@opencode/plugin/gui"
import { groupTurns, type GroupOptions, type HistoryMessage } from "../domain/turns"
import type { TurnRecord } from "../domain/types"
import type { HistorySource } from "./types"

export interface HistoryOptions extends GroupOptions {
  /**
   * How many older message pages to load when the latest turn has no snapshot files yet.
   *
   * The client keeps a window of recent messages. A long turn can start its file changes further back than that
   * window, especially when recent steps only ran commands. Loading a few pages recovers the turn's files without
   * loading an entire large session.
   */
  maxExtraPages?: number
}

/**
 * Reads the messages the desktop app already synced for the session, then groups them into turns.
 *
 * The client store is reactive. It normally holds the latest page of messages for a routed session; when it is
 * empty (for example a session opened straight from a link), this asks the server for the sync once. It also walks
 * older pages until the latest turn has files or the page budget is spent.
 */
export class MessageHistorySource implements HistorySource {
  private readonly maxExtraPages: number

  constructor(private readonly options: HistoryOptions = {}) {
    this.maxExtraPages = Math.max(0, options.maxExtraPages ?? 4)
  }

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

    let pages = 0
    while (
      pages < this.maxExtraPages &&
      messages.length > 0 &&
      !latestTurnHasFiles(messages as HistoryMessage[], this.options) &&
      message.more(session.id)
    ) {
      try {
        await message.loadMore(session.id)
      } catch {
        break
      }
      pages += 1
      messages = message.list(session.id)
    }

    return groupTurns(messages as HistoryMessage[], this.options)
  }
}

function latestTurnHasFiles(messages: readonly HistoryMessage[], options: GroupOptions): boolean {
  const turns = groupTurns(messages, options)
  const latest = turns[turns.length - 1]
  return Boolean(latest && latest.files.length > 0)
}
