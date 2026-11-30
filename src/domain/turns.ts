import { fileChangesFromPaths, mergeFiles } from "./merge"
import type { FileChange, LiveTurnEvent, TurnRecord, TurnStatus } from "./types"

/**
 * The subset of a history message this plugin reads. `@opencode/client`'s `SessionMessageInfo` is structurally
 * compatible with it, which keeps the domain tests independent of the SDK.
 */
export interface HistoryMessage {
  id: string
  type: string
  time?: {
    created?: number
    completed?: number
  }
  snapshot?: {
    files?: readonly string[]
  } | null
  error?: unknown
}

export interface GroupOptions {
  directory?: string
  caseInsensitive?: boolean
  now?: () => number
}

function assistantStatus(message: HistoryMessage): TurnStatus {
  if (message.error) return "failed"
  if (message.time?.completed) return "complete"
  return "pending"
}

function createTurn(id: string, startedAt: number, unattributed = false): TurnRecord {
  return {
    key: id,
    userMessageID: id,
    startedAt,
    status: "pending",
    files: [],
    detail: { status: "idle" },
    ...(unattributed ? { unattributed: true } : {}),
  }
}

function applySnapshot(turn: TurnRecord, files: readonly string[] | undefined, options: GroupOptions): TurnRecord {
  if (!files?.length) return { ...turn, files: [...turn.files] }
  const incoming: FileChange[] = fileChangesFromPaths(files, "history", {
    directory: options.directory,
    caseInsensitive: options.caseInsensitive,
  })
  return {
    ...turn,
    files: mergeFiles(turn.files, incoming, {
      directory: options.directory,
      caseInsensitive: options.caseInsensitive,
    }),
  }
}

/**
 * Group chronological messages into user turns.
 *
 * - A user message opens a turn, keyed by its id.
 * - Every assistant message after it belongs to that turn, including multiple steps.
 * - All `snapshot.files` merge into the turn.
 * - Assistant messages without a preceding user message form an `unattributed` turn.
 */
export function groupTurns(
  messages: readonly HistoryMessage[],
  options: GroupOptions = {},
): TurnRecord[] {
  const now = options.now ?? Date.now
  const ordered = [...messages].sort((a, b) => {
    const at = a.time?.created ?? 0
    const bt = b.time?.created ?? 0
    return at === bt ? a.id.localeCompare(b.id) : at - bt
  })

  const turns: TurnRecord[] = []
  let current: TurnRecord | undefined

  for (const message of ordered) {
    if (message.type === "user") {
      if (current?.status === "pending") {
        current = { ...current, status: "complete", completedAt: current.completedAt ?? message.time?.created }
        turns[turns.length - 1] = current
      }
      current = createTurn(message.id, message.time?.created ?? now())
      turns.push(current)
      continue
    }

    if (message.type !== "assistant") continue

    if (!current) {
      current = createTurn(message.id, message.time?.created ?? now(), true)
      turns.push(current)
    }

    current = applySnapshot(current, message.snapshot?.files, options)
    current = {
      ...current,
      status: assistantStatus(message),
      ...(message.time?.completed ? { completedAt: message.time.completed } : {}),
    }
    turns[turns.length - 1] = current
  }

  return turns
}

/** Find the user turn that owns an assistant message by walking the history backwards. */
export function turnKeyForAssistant(
  messages: readonly HistoryMessage[],
  assistantMessageID: string,
): string | undefined {
  const index = messages.findIndex((message) => message.id === assistantMessageID)
  if (index < 0) return undefined
  for (let at = index - 1; at >= 0; at -= 1) {
    const message = messages[at]
    if (message?.type === "user") return message.id
  }
  return undefined
}

/**
 * Fold one live step event into the turn list.
 *
 * Events are attributed through the assistant message id in history. When that mapping is not available yet, the
 * event joins the latest pending turn, or a synthetic unattributed turn, so it is never dropped.
 */
export function applyLiveEvent(
  turns: readonly TurnRecord[],
  event: LiveTurnEvent,
  messages: readonly HistoryMessage[],
  options: GroupOptions = {},
): TurnRecord[] {
  const key = turnKeyForAssistant(messages, event.assistantMessageID)
  const incoming = fileChangesFromPaths(event.files, "live", {
    directory: options.directory,
    caseInsensitive: options.caseInsensitive,
  })

  const applyTo = (turn: TurnRecord, unattributed: boolean): TurnRecord => ({
    ...turn,
    files: mergeFiles(turn.files, incoming, {
      directory: options.directory,
      caseInsensitive: options.caseInsensitive,
    }),
    status: event.status === "failed" ? "failed" : turn.status === "failed" ? "failed" : "complete",
    completedAt: event.at,
    ...(unattributed || turn.unattributed ? { unattributed: true } : {}),
  })

  const list = [...turns]
  const directIndex = key ? list.findIndex((turn) => turn.key === key) : -1
  if (directIndex >= 0) {
    list[directIndex] = applyTo(list[directIndex]!, false)
    return list
  }

  const pendingIndex = [...list].reverse().findIndex((turn) => turn.status === "pending")
  if (pendingIndex >= 0) {
    const index = list.length - 1 - pendingIndex
    list[index] = applyTo(list[index]!, true)
    return list
  }

  const synthetic = applyTo(
    createTurn(`live:${event.assistantMessageID}`, event.at, true),
    true,
  )
  list.push(synthetic)
  return list
}

/**
 * Reapply loaded history over a live list. Existing live files and detail state are preserved, and synthetic live
 * turns stay when history has no user turn for them.
 */
export function mergeTurnLists(
  existing: readonly TurnRecord[],
  history: readonly TurnRecord[],
  options: GroupOptions = {},
  messages?: readonly HistoryMessage[],
): TurnRecord[] {
  const result: TurnRecord[] = []
  const byKey = new Map(existing.map((turn) => [turn.key, turn]))

  for (const turn of history) {
    const previous = byKey.get(turn.key)
    if (!previous) {
      result.push(turn)
      continue
    }

    result.push({
      ...turn,
      files: mergeFiles(turn.files, previous.files, {
        directory: options.directory,
        caseInsensitive: options.caseInsensitive,
      }),
      detail: previous.detail,
      status: preferStatus(previous.status, turn.status),
      completedAt: previous.completedAt ?? turn.completedAt,
      ...(previous.unattributed ? { unattributed: true } : {}),
    })
  }

  const known = new Set(result.map((turn) => turn.key))
  for (const turn of existing) {
    if (known.has(turn.key) || !turn.key.startsWith("live:")) continue

    // A synthetic turn can be attributed once its assistant message reaches history. Merge it into the owner and do
    // not keep a duplicate unattributed turn.
    const assistantID = turn.key.slice("live:".length)
    const ownerKey = messages ? turnKeyForAssistant(messages, assistantID) : undefined
    const ownerIndex = ownerKey ? result.findIndex((item) => item.key === ownerKey) : -1
    if (ownerIndex >= 0) {
      const owner = result[ownerIndex]!
      result[ownerIndex] = {
        ...owner,
        files: mergeFiles(owner.files, turn.files, {
          directory: options.directory,
          caseInsensitive: options.caseInsensitive,
        }),
        status: preferStatus(owner.status, turn.status),
        completedAt: owner.completedAt ?? turn.completedAt,
      }
      continue
    }

    result.push(turn)
  }

  return result.sort((a, b) => a.startedAt - b.startedAt)
}

function preferStatus(live: TurnStatus, history: TurnStatus): TurnStatus {
  if (live === "failed") return "failed"
  if (history === "failed") return "failed"
  if (live === "complete" || history === "complete") return "complete"
  return "pending"
}
