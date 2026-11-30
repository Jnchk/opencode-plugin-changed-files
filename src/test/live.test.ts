import { describe, expect, it, vi } from "vitest"
import type { MountedSession } from "@opencode/plugin/gui"
import type { LiveTurnEvent } from "../domain/types"
import { SessionEventLiveSource } from "../sources/live"

type Handler = (event: unknown) => void

function sessionWithHandlers(): {
  session: MountedSession
  handlers: Map<string, Handler>
  off: ReturnType<typeof vi.fn>
} {
  const handlers = new Map<string, Handler>()
  const off = vi.fn()
  const session = {
    id: "s1",
    key: "sidecar\ns1",
    server: {
      data: {
        on: (type: string, handler: Handler) => {
          handlers.set(type, handler)
          return off
        },
      },
    },
  } as unknown as MountedSession
  return { session, handlers, off }
}

describe("SessionEventLiveSource", () => {
  it("normalizes session.step.ended", () => {
    const { session, handlers } = sessionWithHandlers()
    const events: LiveTurnEvent[] = []
    const source = new SessionEventLiveSource()
    const unsubscribe = source.subscribe(session, (event) => events.push(event))

    handlers.get("session.step.ended")?.({
      created: 50,
      data: { sessionID: "s1", assistantMessageID: "a1", files: ["src/a.ts"] },
    })

    expect(events).toEqual([
      { sessionID: "s1", assistantMessageID: "a1", status: "complete", files: ["src/a.ts"], at: 50 },
    ])
    unsubscribe()
  })

  it("normalizes session.step.failed", () => {
    const { session, handlers } = sessionWithHandlers()
    const events: LiveTurnEvent[] = []
    new SessionEventLiveSource().subscribe(session, (event) => events.push(event))

    handlers.get("session.step.failed")?.({
      created: 60,
      data: { sessionID: "s1", assistantMessageID: "a2", files: ["x.ts"] },
    })

    expect(events[0]).toMatchObject({ status: "failed", files: ["x.ts"] })
  })

  it("ignores another session's events and malformed files", () => {
    const { session, handlers } = sessionWithHandlers()
    const events: LiveTurnEvent[] = []
    new SessionEventLiveSource().subscribe(session, (event) => events.push(event))

    handlers.get("session.step.ended")?.({
      created: 1,
      data: { sessionID: "other", assistantMessageID: "a1", files: ["x"] },
    })
    handlers.get("session.step.ended")?.({
      created: 2,
      data: { sessionID: "s1", assistantMessageID: "a1", files: ["ok.ts", 3, ""] },
    })

    expect(events).toHaveLength(1)
    expect(events[0]?.files).toEqual(["ok.ts"])
  })

  it("unsubscribes both event types", () => {
    const { session, off } = sessionWithHandlers()
    const unsubscribe = new SessionEventLiveSource().subscribe(session, () => {})
    unsubscribe()
    expect(off).toHaveBeenCalledTimes(2)
  })
})
