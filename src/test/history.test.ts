import { describe, expect, it, vi } from "vitest"
import type { MountedSession } from "@opencode/plugin/gui"
import { MessageHistorySource } from "../sources/history"

function session(messages: unknown[], sync = vi.fn(async () => undefined)): MountedSession {
  return {
    id: "s1",
    key: "sidecar\ns1",
    directory: "/repo",
    server: {
      data: {
        session: {
          message: {
            list: () => messages,
            sync,
          },
        },
      },
    },
  } as unknown as MountedSession
}

const user = { id: "u1", type: "user", time: { created: 1 } }
const assistant = {
  id: "a1",
  type: "assistant",
  time: { created: 2, completed: 3 },
  snapshot: { files: ["src/a.ts"] },
}

describe("MessageHistorySource", () => {
  it("groups the synced message list", async () => {
    const source = new MessageHistorySource({ directory: "/repo" })
    const turns = await source.load(session([user, assistant]))
    expect(turns).toHaveLength(1)
    expect(turns[0]?.files[0]?.path).toBe("src/a.ts")
  })

  it("syncs once when the client has no messages yet", async () => {
    const sync = vi.fn(async () => undefined)
    const source = new MessageHistorySource()
    await source.load(session([], sync))
    expect(sync).toHaveBeenCalledWith("s1")
  })

  it("does not throw when sync fails", async () => {
    const sync = vi.fn(async () => {
      throw new Error("offline")
    })
    const source = new MessageHistorySource()
    await expect(source.load(session([], sync))).resolves.toEqual([])
  })

  it("returns an empty ledger for an empty history", async () => {
    const source = new MessageHistorySource()
    await expect(source.load(session([], vi.fn(async () => undefined)))).resolves.toEqual([])
  })
})
