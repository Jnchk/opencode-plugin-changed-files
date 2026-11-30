import { describe, expect, it } from "vitest"
import { mergeFiles, normalizePath } from "../domain/merge"
import type { FileChange } from "../domain/types"

const change = (path: string, kind: FileChange["kind"], extra: Partial<FileChange> = {}): FileChange => ({
  path,
  kind,
  source: "history",
  ...extra,
})

describe("normalizePath", () => {
  it("normalizes separators, dot segments and duplicate slashes", () => {
    expect(normalizePath(".\\src\\a.ts")).toBe("src/a.ts")
    expect(normalizePath("./src//nested/../a.ts")).toBe("src/a.ts")
  })

  it("removes an absolute session directory prefix", () => {
    expect(normalizePath("D:\\code\\repo\\src\\a.ts", { directory: "D:/code/repo" })).toBe("src/a.ts")
    expect(normalizePath("/home/me/repo/src/a.ts", { directory: "/home/me/repo/" })).toBe("src/a.ts")
  })

  it("uses case as-is unless case-insensitive is requested", () => {
    expect(normalizePath("Src/A.ts")).toBe("Src/A.ts")
    expect(normalizePath("Src/A.ts", { caseInsensitive: true })).toBe("src/a.ts")
  })
})

describe("mergeFiles", () => {
  it("de-duplicates by normalized path and keeps the first display path", () => {
    const result = mergeFiles([change("src/a.ts", "modify")], [change("./src\\a.ts", "unknown", { source: "live" })])
    expect(result).toHaveLength(1)
    expect(result[0]?.path).toBe("src/a.ts")
    expect(result[0]?.kind).toBe("modify")
  })

  it("lets a more specific kind win", () => {
    const result = mergeFiles([change("src/a.ts", "unknown")], [change("src/a.ts", "add")])
    expect(result[0]?.kind).toBe("add")
  })

  it("keeps a known kind when an unknown arrives", () => {
    const result = mergeFiles([change("src/a.ts", "delete")], [change("src/a.ts", "unknown", { source: "diff" })])
    expect(result[0]?.kind).toBe("delete")
  })

  it("prefers incoming stats and carries them across duplicates", () => {
    const result = mergeFiles(
      [change("src/a.ts", "modify", { additions: 1 })],
      [change("src/a.ts", "modify", { additions: 12, deletions: 3, source: "diff" })],
    )
    expect(result[0]).toMatchObject({ additions: 12, deletions: 3, source: "diff" })
  })

  it("de-duplicates case-insensitively on Windows-style options", () => {
    const result = mergeFiles(
      [change("Src/A.ts", "modify")],
      [change("src/a.ts", "add")],
      { caseInsensitive: true },
    )
    expect(result).toHaveLength(1)
    expect(result[0]?.path).toBe("src/a.ts")
    expect(result[0]?.kind).toBe("add")
  })

  it("sorts by path", () => {
    const result = mergeFiles([change("b.ts", "add"), change("a.ts", "add")], [])
    expect(result.map((file) => file.path)).toEqual(["a.ts", "b.ts"])
  })
})
