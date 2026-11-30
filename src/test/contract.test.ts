import { describe, expect, it } from "vitest"
import ended from "./fixtures/session-step-ended.json"
import failed from "./fixtures/session-step-failed.json"
import messages from "./fixtures/messages.json"
import diff from "./fixtures/session-diff.json"
import meta from "./fixtures/fixture-meta.json"
import { groupTurns } from "../domain/turns"
import { normalizeDiffPayload } from "../sources/diff"

describe("Phase 0 captured contracts", () => {
  it("captures a real session.step.ended with files", () => {
    expect(ended.type).toBe("session.step.ended")
    expect(ended.data.sessionID).toBe(meta.sessionID)
    expect(ended.data.assistantMessageID).toMatch(/^msg_/)
    expect(ended.data.files).toContain(".phase0-fixture-2.txt")
  })

  it("captures a step failure with the same attribution fields", () => {
    expect(failed.type).toBe("session.step.failed")
    expect(failed.data.sessionID).toBe(ended.data.sessionID)
    expect(failed.data.assistantMessageID).toBe(ended.data.assistantMessageID)
    expect(failed.data.error.type).toBe("provider")
    expect(failed.data.files).toContain(".phase0-fixture-2.txt")
  })

  it("captures a real message list with assistant snapshot.files", () => {
    const assistant = messages.data.find((message) => message.type === "assistant" && message.snapshot)
    expect(assistant?.snapshot?.files).toContain(".phase0-fixture-2.txt")
    expect(assistant?.snapshot?.start).toBeTruthy()
    expect(assistant?.snapshot?.end).toBeTruthy()
  })

  it("groups the captured messages into one turn", () => {
    const turns = groupTurns(messages.data as never[])
    expect(turns).toHaveLength(1)
    expect(turns[0]?.key).toBe(meta.userMessageID)
    expect(turns[0]?.files[0]?.path).toBe(".phase0-fixture-2.txt")
    expect(turns[0]?.status).toBe("complete")
  })

  it("captures a real session diff envelope", () => {
    const files = normalizeDiffPayload(diff)
    expect(files).toHaveLength(1)
    expect(files[0]).toMatchObject({
      path: ".phase0-fixture-2.txt",
      kind: "add",
      additions: 1,
      deletions: 0,
      source: "diff",
    })
  })
})
