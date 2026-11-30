import type { MountedSession } from "@opencode/plugin/gui"
import { normalizePath } from "../domain/merge"
import type { FileChange, FileChangeKind, TurnRecord } from "../domain/types"
import type { DiffSource } from "./types"

export type DiffErrorKind = "aborted" | "timeout" | "not-found" | "unavailable" | "unknown"

/** A safe, loggable diff failure. It never carries file content or a patch. */
export class DiffError extends Error {
  constructor(
    readonly kind: DiffErrorKind,
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message)
    this.name = "DiffError"
  }
}

interface RawFileDiff {
  file?: unknown
  patch?: unknown
  additions?: unknown
  deletions?: unknown
  status?: unknown
  more?: unknown
}

interface RawDiffEnvelope {
  data?: unknown
}

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined
  const record = error as Record<string, unknown>
  const direct = record.status ?? record.statusCode
  if (typeof direct === "number") return direct
  const response = record.response
  if (response && typeof response === "object" && typeof (response as { status?: unknown }).status === "number") {
    return (response as { status: number }).status
  }
  const cause = record.cause
  return cause ? statusOf(cause) : undefined
}

function isBinaryPatch(patch: string): boolean {
  return /^Binary files /m.test(patch) || /^GIT binary patch/m.test(patch)
}

function toKind(status: unknown): FileChangeKind {
  switch (status) {
    case "added":
      return "add"
    case "deleted":
      return "delete"
    case "modified":
      return "modify"
    default:
      return "unknown"
  }
}

function numberOrUndefined(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : undefined
}

/**
 * Normalize the SDK response into `FileChange[]`.
 *
 * Accepts both the promise SDK's unwrapped array and the wire envelope `{ data: [...] }`, so a fallback fetch (or a
 * future SDK change) still works.
 */
export function normalizeDiffPayload(
  payload: unknown,
  directory?: string,
): FileChange[] {
  const value = Array.isArray(payload)
    ? payload
    : payload && typeof payload === "object" && Array.isArray((payload as RawDiffEnvelope).data)
      ? (payload as RawDiffEnvelope).data
      : []

  const files: FileChange[] = []
  for (const item of value as RawFileDiff[]) {
    if (!item || typeof item !== "object" || typeof item.file !== "string" || !item.file) continue
    const path = normalizePath(item.file, { directory })
    const patch = typeof item.patch === "string" ? item.patch : ""
    const binary = isBinaryPatch(patch)
    const additions = binary ? undefined : numberOrUndefined(item.additions)
    const deletions = binary ? undefined : numberOrUndefined(item.deletions)

    files.push({
      path,
      kind: toKind(item.status),
      source: "diff",
      ...(binary ? { binary: true } : {}),
      ...(additions === undefined ? {} : { additions }),
      ...(deletions === undefined ? {} : { deletions }),
    })
  }

  return files
}

/**
 * Phase C diff source. The only place that calls the session diff API.
 *
 * SDK: `session.server.client.session.diff({ sessionID, from })` -> `Promise<FileDiffInfo[]>`.
 * The location header makes a session in a worktree resolve against that directory.
 */
export class SessionDiffSource implements DiffSource {
  async load(session: MountedSession, turn: TurnRecord, signal: AbortSignal): Promise<FileChange[]> {
    if (turn.unattributed) return []

    const headers = {
      "x-opencode-directory": encodeURIComponent(session.directory),
    }

    try {
      const result = await session.server.client.session.diff(
        { sessionID: session.id, from: turn.userMessageID },
        { signal, headers },
      )
      return normalizeDiffPayload(result, session.directory)
    } catch (error) {
      if (signal.aborted) {
        throw new DiffError("aborted", "Diff request aborted", false)
      }

      const status = statusOf(error)
      if (status === 404 || status === 400) return []
      if (status === 401 || status === 403) {
        throw new DiffError("unavailable", "Session diff is not available", false, status)
      }
      throw new DiffError(
        "unknown",
        status ? `Session diff failed (${status})` : "Session diff failed",
        true,
        status,
      )
    }
  }
}
