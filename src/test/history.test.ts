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
            more: () => false,
            loadMore: async () => undefined,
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

  it("loads older pages until the latest turn has files", async () => {
    const pages: unknown[][] = [
      [{ id: "a2", type: "assistant", time: { created: 5, completed: 6 } }],
      [
        { id: "u1", type: "user", time: { created: 1 } },
        { id: "a1", type: "assistant", time: { created: 2, completed: 3 }, snapshot: { files: ["src/a.ts"] } },
      ],
    ]
    let page = 0
    const loadMore = vi.fn(async () => {
      page += 1
    })
    const fake = {
      id: "s1",
      key: "sidecar\ns1",
      directory: "/repo",
      server: {
        data: {
          session: {
            message: {
              list: () => pages[page],
              sync: async () => undefined,
              more: () => page < pages.length - 1,
              loadMore,
            },
          },
        },
      },
    } as unknown as MountedSession

    const source = new MessageHistorySource({ maxExtraPages: 4 })
    const turns = await source.load(fake)
    expect(loadMore).toHaveBeenCalledTimes(1)
    expect(turns).toHaveLength(1)
    expect(turns[0]?.files[0]?.path).toBe("src/a.ts")
  })

  it("stops at the page budget", async () => {
    let page = 0
    const fake = {
      id: "s1",
      key: "sidecar\ns1",
      directory: "/repo",
      server: {
        data: {
          session: {
            message: {
              list: () => [{ id: `a${page}`, type: "assistant", time: { created: page + 1, completed: page + 2 } }],
              sync: async () => undefined,
              more: () => true,
              loadMore: async () => {
                page += 1
              },
            },
          },
        },
      },
    } as unknown as MountedSession

    const source = new MessageHistorySource({ maxExtraPages: 2 })
    await source.load(fake)
    expect(page).toBe(2)
  })
})
