import { describe, expect, it, vi } from "vitest"
import type { MountedSession } from "@opencode/plugin/gui"
import type { TurnRecord } from "../domain/types"
import { DiffError, SessionDiffSource, normalizeDiffPayload } from "../sources/diff"

const turn: TurnRecord = {
  key: "u1",
  userMessageID: "u1",
  startedAt: 1,
  status: "complete",
  files: [],
  detail: { status: "idle" },
}

function sessionWith(diff: unknown): MountedSession {
  return {
    id: "s1",
    key: "sidecar\ns1",
    directory: "/repo",
    server: { client: { session: { diff } } },
  } as unknown as MountedSession
}

describe("normalizeDiffPayload", () => {
  it("maps statuses, paths and stats", () => {
    const files = normalizeDiffPayload([
      { file: "src/a.ts", patch: "@@", additions: 3, deletions: 1, status: "modified" },
      { file: "src/b.ts", patch: "@@", additions: 2, deletions: 0, status: "added" },
      { file: "src/c.ts", patch: "@@", additions: 0, deletions: 4, status: "deleted" },
    ])
    expect(files).toEqual([
      { path: "src/a.ts", kind: "modify", additions: 3, deletions: 1, source: "diff" },
      { path: "src/b.ts", kind: "add", additions: 2, deletions: 0, source: "diff" },
      { path: "src/c.ts", kind: "delete", additions: 0, deletions: 4, source: "diff" },
    ])
  })

  it("accepts the { data } envelope", () => {
    const files = normalizeDiffPayload({ data: [{ file: "a.ts", patch: "", additions: 0, deletions: 0, status: "modified" }] })
    expect(files).toHaveLength(1)
  })

  it("marks binary files and drops line stats", () => {
    const files = normalizeDiffPayload([
      { file: "logo.png", patch: "Binary files a/logo.png and b/logo.png differ", additions: 0, deletions: 0, status: "modified" },
    ])
    expect(files[0]).toMatchObject({ path: "logo.png", binary: true, kind: "modify" })
    expect(files[0]?.additions).toBeUndefined()
    expect(files[0]?.deletions).toBeUndefined()
  })

  it("skips malformed entries", () => {
    expect(normalizeDiffPayload([{ nope: 1 }, null])).toEqual([])
    expect(normalizeDiffPayload("nope")).toEqual([])
  })
})

describe("SessionDiffSource", () => {
  it("calls the SDK with the turn boundary and location header", async () => {
    const diff = vi.fn(async () => [
      { file: "src/a.ts", patch: "@@", additions: 1, deletions: 2, status: "modified" },
    ])
    const source = new SessionDiffSource()
    const files = await source.load(sessionWith(diff), turn, new AbortController().signal)

    expect(diff).toHaveBeenCalledWith(
      { sessionID: "s1", from: "u1" },
      expect.objectContaining({
        headers: { "x-opencode-directory": encodeURIComponent("/repo") },
      }),
    )
    expect(files[0]).toMatchObject({ path: "src/a.ts", additions: 1, deletions: 2 })
  })

  it("degrades a 404 to an empty list", async () => {
    const source = new SessionDiffSource()
    const diff = vi.fn(async () => {
      throw { status: 404 }
    })
    await expect(source.load(sessionWith(diff), turn, new AbortController().signal)).resolves.toEqual([])
  })

  it("degrades a 400 to an empty list", async () => {
    const source = new SessionDiffSource()
    const diff = vi.fn(async () => {
      throw { statusCode: 400 }
    })
    await expect(source.load(sessionWith(diff), turn, new AbortController().signal)).resolves.toEqual([])
  })

  it("reports a retryable error for a server failure", async () => {
    const source = new SessionDiffSource()
    const diff = vi.fn(async () => {
      throw { status: 500 }
    })
    await expect(source.load(sessionWith(diff), turn, new AbortController().signal)).rejects.toMatchObject({
      kind: "unknown",
      retryable: true,
    })
  })

  it("reports an abort", async () => {
    const controller = new AbortController()
    const diff = vi.fn(async () => {
      controller.abort()
      throw new DOMException("aborted", "AbortError")
    })
    const source = new SessionDiffSource()
    await expect(source.load(sessionWith(diff), turn, controller.signal)).rejects.toBeInstanceOf(DiffError)
  })

  it("never requests an unattributed turn", async () => {
    const diff = vi.fn()
    const source = new SessionDiffSource()
    const files = await source.load(
      sessionWith(diff),
      { ...turn, unattributed: true },
      new AbortController().signal,
    )
    expect(files).toEqual([])
    expect(diff).not.toHaveBeenCalled()
  })
})
