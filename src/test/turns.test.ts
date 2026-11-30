import { describe, expect, it } from "vitest"
import { groupTurns, applyLiveEvent, mergeTurnLists, turnKeyForAssistant, type HistoryMessage } from "../domain/turns"
import { latestTurnWithFiles, limitTurns, reconcileSelection, stepTurn } from "../state/selector"

const message = (overrides: Partial<HistoryMessage> & { id: string; type: string }): HistoryMessage => ({
  time: { created: 1 },
  ...overrides,
})

describe("groupTurns", () => {
  it("groups multiple assistant steps into one user turn", () => {
    const turns = groupTurns([
      message({ id: "u1", type: "user", time: { created: 10 } }),
      message({
        id: "a1",
        type: "assistant",
        time: { created: 11, completed: 12 },
        snapshot: { files: ["src/a.ts"] },
      }),
      message({
        id: "a2",
        type: "assistant",
        time: { created: 13, completed: 14 },
        snapshot: { files: ["src/b.ts"] },
      }),
    ])

    expect(turns).toHaveLength(1)
    expect(turns[0]?.key).toBe("u1")
    expect(turns[0]?.files.map((file) => file.path)).toEqual(["src/a.ts", "src/b.ts"])
    expect(turns[0]?.status).toBe("complete")
    expect(turns[0]?.completedAt).toBe(14)
  })

  it("marks a failed assistant step as failed", () => {
    const turns = groupTurns([
      message({ id: "u1", type: "user" }),
      message({ id: "a1", type: "assistant", time: { created: 2 }, error: { message: "boom" } }),
    ])
    expect(turns[0]?.status).toBe("failed")
  })

  it("treats a missing snapshot as no files", () => {
    const turns = groupTurns([
      message({ id: "u1", type: "user" }),
      message({ id: "a1", type: "assistant", time: { created: 2, completed: 3 } }),
    ])
    expect(turns[0]?.files).toEqual([])
  })

  it("sorts out-of-order messages by creation time", () => {
    const turns = groupTurns([
      message({ id: "a1", type: "assistant", time: { created: 2, completed: 3 }, snapshot: { files: ["b.ts"] } }),
      message({ id: "u1", type: "user", time: { created: 10 } }),
    ])
    expect(turns).toHaveLength(2)
    expect(turns[0]?.unattributed).toBe(true)
    expect(turns[1]?.key).toBe("u1")
  })

  it("marks an assistant message without a user message as unattributed", () => {
    const turns = groupTurns([message({ id: "a1", type: "assistant", time: { created: 2, completed: 3 } })])
    expect(turns[0]?.unattributed).toBe(true)
  })
})

describe("live events", () => {
  const messages: HistoryMessage[] = [
    message({ id: "u1", type: "user", time: { created: 1 } }),
    message({ id: "a1", type: "assistant", time: { created: 2, completed: 3 } }),
  ]

  it("attributes an event through the assistant message", () => {
    const turns = groupTurns(messages)
    const next = applyLiveEvent(
      turns,
      { sessionID: "s", assistantMessageID: "a1", status: "complete", files: ["src/a.ts"], at: 4 },
      messages,
    )
    expect(next[0]?.files[0]?.path).toBe("src/a.ts")
  })

  it("falls back to the pending turn when the assistant is unknown", () => {
    const turns = groupTurns([message({ id: "u1", type: "user", time: { created: 1 } })])
    const next = applyLiveEvent(
      turns,
      { sessionID: "s", assistantMessageID: "missing", status: "complete", files: ["src/a.ts"], at: 4 },
      messages,
    )
    expect(next[0]?.unattributed).toBe(true)
    expect(next[0]?.files).toHaveLength(1)
  })

  it("creates an unattributed turn when nothing is pending", () => {
    const next = applyLiveEvent(
      [],
      { sessionID: "s", assistantMessageID: "a1", status: "failed", files: ["x.ts"], at: 9 },
      messages,
    )
    expect(next[0]?.key).toBe("live:a1")
    expect(next[0]?.status).toBe("failed")
  })

  it("does not duplicate repeated files", () => {
    const turns = groupTurns(messages)
    const once = applyLiveEvent(
      turns,
      { sessionID: "s", assistantMessageID: "a1", status: "complete", files: ["a.ts"], at: 4 },
      messages,
    )
    const twice = applyLiveEvent(
      once,
      { sessionID: "s", assistantMessageID: "a1", status: "complete", files: ["./a.ts"], at: 5 },
      messages,
    )
    expect(twice[0]?.files).toHaveLength(1)
  })

  it("maps assistant ids to the preceding user turn", () => {
    expect(turnKeyForAssistant(messages, "a1")).toBe("u1")
    expect(turnKeyForAssistant(messages, "nope")).toBeUndefined()
  })
})

describe("mergeTurnLists", () => {
  it("keeps live files and detail when history arrives", () => {
    const history = groupTurns([
      message({ id: "u1", type: "user" }),
      message({ id: "a1", type: "assistant", time: { created: 2, completed: 3 }, snapshot: { files: ["a.ts"] } }),
    ])
    const live = applyLiveEvent(
      groupTurns([message({ id: "u1", type: "user" })]),
      { sessionID: "s", assistantMessageID: "a1", status: "complete", files: ["b.ts"], at: 4 },
      [message({ id: "u1", type: "user" })],
    )
    live[0]!.detail = { status: "ready", files: [] }
    const merged = mergeTurnLists(live, history)
    expect(merged[0]?.files.map((file) => file.path)).toEqual(["a.ts", "b.ts"])
    expect(merged[0]?.detail.status).toBe("ready")
  })

  it("folds a synthetic live turn into its owner once history arrives", () => {
    const messages: HistoryMessage[] = [
      message({ id: "u1", type: "user", time: { created: 1 } }),
      message({ id: "a1", type: "assistant", time: { created: 2, completed: 3 } }),
    ]
    const history = groupTurns([
      message({ id: "u1", type: "user", time: { created: 1 } }),
      message({ id: "a1", type: "assistant", time: { created: 2, completed: 3 }, snapshot: { files: ["a.ts"] } }),
    ])
    const synthetic = applyLiveEvent(
      [],
      { sessionID: "s", assistantMessageID: "a1", status: "complete", files: ["b.ts"], at: 4 },
      messages,
    )
    const merged = mergeTurnLists(synthetic, history, {}, messages)
    expect(merged).toHaveLength(1)
    expect(merged[0]?.key).toBe("u1")
    expect(merged[0]?.files.map((file) => file.path)).toEqual(["a.ts", "b.ts"])
  })
})

describe("selector", () => {
  const turn = (key: string, paths: string[] = []) => ({
    key,
    userMessageID: key,
    startedAt: Number(key.replace(/\D/g, "")) || 0,
    status: "complete" as const,
    files: paths.map((path) => ({ path, kind: "modify" as const, source: "history" as const })),
    detail: { status: "idle" as const },
  })

  it("limits to the newest turns", () => {
    expect(limitTurns([turn("1"), turn("2"), turn("3")], 2).map((item) => item.key)).toEqual(["2", "3"])
  })

  it("selects the latest changed turn by default", () => {
    expect(latestTurnWithFiles([turn("1", ["a.ts"]), turn("2")])?.key).toBe("1")
  })

  it("follows a new default while the user was following the previous one", () => {
    expect(reconcileSelection([turn("1", ["a.ts"])], [turn("1", ["a.ts"]), turn("2", ["b.ts"])], "1")).toBe("2")
  })

  it("keeps an explicitly chosen older turn", () => {
    expect(reconcileSelection([turn("1", ["a.ts"]), turn("2", ["b.ts"])], [turn("1", ["a.ts"]), turn("2", ["b.ts"]), turn("3", ["c.ts"])], "1")).toBe("1")
  })

  it("steps within bounds", () => {
    const turns = [turn("1"), turn("2"), turn("3")]
    expect(stepTurn(turns, "1", -1)).toBe("1")
    expect(stepTurn(turns, "1", 1)).toBe("2")
    expect(stepTurn(turns, "3", 1)).toBe("3")
  })
})
