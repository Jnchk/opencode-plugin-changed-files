import type { FileChange, FileChangeKind } from "./types"

/**
 * Rank of a kind by specificity. `unknown` never wins over a concrete kind; a concrete kind from a later source
 * (live, then diff) wins over an earlier concrete kind.
 */
const KIND_RANK: Record<FileChangeKind, number> = {
  unknown: 0,
  modify: 1,
  rename: 2,
  add: 3,
  delete: 4,
}

export interface PathOptions {
  /** Session directory. Absolute paths under it are converted to session-relative paths. */
  directory?: string
  /** Compare paths case-insensitively. Defaults to false; callers pass true on Windows. */
  caseInsensitive?: boolean
}

function stripDirectory(path: string, directory?: string): string {
  if (!directory) return path
  const dir = directory.replace(/\\/g, "/").replace(/\/+$/, "")
  if (!dir) return path
  if (path.toLowerCase() === dir.toLowerCase()) return ""
  const prefix = `${dir.toLowerCase()}/`
  if (path.toLowerCase().startsWith(prefix)) return path.slice(dir.length + 1)
  return path
}

/**
 * Normalize a path to a session-relative, forward-slash form.
 *
 * This stays deliberately simple: it does not touch the filesystem and never resolves symlinks. It only removes
 * noise that would otherwise duplicate a row (backslashes, `./`, duplicate slashes, an absolute session prefix).
 */
export function normalizePath(input: string, options: PathOptions = {}): string {
  let path = input.trim().replace(/\\/g, "/")
  if (path.startsWith("file://")) path = path.slice("file://".length)
  path = stripDirectory(path, options.directory)
  path = path.replace(/\/{2,}/g, "/")

  const parts: string[] = []
  for (const part of path.split("/")) {
    if (!part || part === ".") continue
    if (part === "..") {
      parts.pop()
      continue
    }
    parts.push(part)
  }
  const normalized = parts.join("/")
  return options.caseInsensitive ? normalized.toLowerCase() : normalized
}

/** Identity used for de-duplication. The display path keeps its original casing. */
export function pathKey(path: string, options: PathOptions = {}): string {
  return normalizePath(path, options)
}

export interface MergeOptions extends PathOptions {}

/**
 * Merge incoming changes into an existing list.
 *
 * - De-duplicates by normalized path.
 * - Keeps the display path from the first occurrence.
 * - Lets a more specific kind replace a less specific one; an equal kind from a newer source wins.
 * - Keeps stats when either side has them, preferring incoming stats.
 */
export function mergeFiles(
  existing: readonly FileChange[],
  incoming: readonly FileChange[],
  options: MergeOptions = {},
): FileChange[] {
  const merged = new Map<string, FileChange>()

  const put = (change: FileChange) => {
    const key = pathKey(change.path, options)
    if (!key) return
    const current = merged.get(key)
    if (!current) {
      merged.set(key, { ...change, path: normalizeDisplayPath(change.path, options) })
      return
    }

    const currentRank = KIND_RANK[current.kind]
    const incomingRank = KIND_RANK[change.kind]
    const kind = incomingRank >= currentRank ? change.kind : current.kind
    const next: FileChange = {
      ...current,
      kind,
    }

    if (change.binary) {
      next.binary = true
      next.additions = undefined
      next.deletions = undefined
    } else {
      if (change.additions !== undefined) next.additions = change.additions
      if (change.deletions !== undefined) next.deletions = change.deletions
      if (change.binary === false) next.binary = false
    }
    if (change.source === "diff" || change.kind !== "unknown") next.source = change.source

    merged.set(key, next)
  }

  for (const change of existing) put(change)
  for (const change of incoming) put(change)

  return [...merged.values()].sort((a, b) => a.path.localeCompare(b.path))
}

function normalizeDisplayPath(path: string, options: PathOptions): string {
  let display = path.trim().replace(/\\/g, "/")
  if (display.startsWith("file://")) display = display.slice("file://".length)
  display = stripDirectory(display, options.directory)
  display = display.replace(/\/{2,}/g, "/").replace(/^\.\//, "")

  const parts: string[] = []
  for (const part of display.split("/")) {
    if (!part || part === ".") continue
    if (part === "..") {
      parts.pop()
      continue
    }
    parts.push(part)
  }
  const normalized = parts.join("/")
  return options.caseInsensitive ? normalized.toLowerCase() : normalized
}

export function fileChangesFromPaths(
  paths: readonly string[],
  source: FileChange["source"],
  options: PathOptions = {},
): FileChange[] {
  return paths.map((path) => ({
    path: normalizeDisplayPath(path, options),
    kind: "unknown",
    source,
  }))
}
