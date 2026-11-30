import type { TurnRecord } from "../domain/types"

/** Turns kept in the footer, oldest first, limited to the newest `maxTurns`. */
export function limitTurns(turns: readonly TurnRecord[], maxTurns: number): TurnRecord[] {
  if (maxTurns <= 0) return []
  return turns.slice(Math.max(0, turns.length - maxTurns))
}

export function latestTurn(turns: readonly TurnRecord[]): TurnRecord | undefined {
  return turns[turns.length - 1]
}

export function selectedTurn(
  turns: readonly TurnRecord[],
  key: string | undefined,
): TurnRecord | undefined {
  if (!key) return latestTurn(turns)
  return turns.find((turn) => turn.key === key) ?? latestTurn(turns)
}

export function turnIndex(turns: readonly TurnRecord[], key: string | undefined): number {
  if (!key) return Math.max(0, turns.length - 1)
  const index = turns.findIndex((turn) => turn.key === key)
  return index >= 0 ? index : Math.max(0, turns.length - 1)
}

/** Move by `delta` turns, clamped to the list. */
export function stepTurn(
  turns: readonly TurnRecord[],
  key: string | undefined,
  delta: number,
): string | undefined {
  if (turns.length === 0) return undefined
  const next = Math.min(turns.length - 1, Math.max(0, turnIndex(turns, key) + delta))
  return turns[next]?.key
}

/** The latest turn that actually has file changes; used as the default selection. */
export function latestTurnWithFiles(turns: readonly TurnRecord[]): TurnRecord | undefined {
  for (let at = turns.length - 1; at >= 0; at -= 1) {
    const turn = turns[at]
    if (turn && (turn.files.length > 0 || turn.detail.status === "ready")) return turn
  }
  return latestTurn(turns)
}

/**
 * Keep a useful selection across updates.
 *
 * - No previous selection: select the latest turn with changes.
 * - The user was following the previous default: follow the next default (so a new changed turn shows up).
 * - The user picked an older turn: keep it while it exists.
 * - The selected turn disappeared (trim/removal): fall back to the default.
 */
export function reconcileSelection(
  previousTurns: readonly TurnRecord[],
  nextTurns: readonly TurnRecord[],
  selectedKey: string | undefined,
  previousDefault?: string,
): string | undefined {
  if (nextTurns.length === 0) return undefined
  const nextDefault = latestTurnWithFiles(nextTurns)?.key ?? latestTurn(nextTurns)?.key
  const followed = previousDefault ?? latestTurnWithFiles(previousTurns)?.key

  if (!selectedKey) return nextDefault
  if (!nextTurns.some((turn) => turn.key === selectedKey)) return nextDefault
  if (followed !== undefined && selectedKey === followed) return nextDefault
  return selectedKey
}
