import { createRoot, createSignal } from "solid-js"
import { describe, expect, it, vi } from "vitest"
import type { Context, MountedSession } from "@opencode/plugin/gui"
import { createFooterController } from "../state/session-cache"
import messages from "./fixtures/messages.json"

type Handler = (event: unknown) => void

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function makeSession(id: string, list: unknown[], diff?: ReturnType<typeof vi.fn>, provider: string | null = "git") {
  const handlers = new Map<string, Handler>()
  const data = {
    session: {
      message: {
        list: () => list,
        sync: async () => undefined,
      },
    },
    location: {
      vcs: {
        info: () => undefined,
      },
    },
    on: (type: string, handler: Handler) => {
      handlers.set(type, handler)
      return () => handlers.delete(type)
    },
  }
  const session = {
    id,
    key: `sidecar\n${id}`,
    directory: "/repo",
    location: { directory: "/repo" },
    server: {
      connected: true,
      data,
      client: {
        vcs: { get: async () => ({ data: provider ? { provider, branch: "main" } : { branch: {} } }) },
        session: { diff: diff ?? vi.fn(async () => []) },
      },
    },
  } as unknown as MountedSession
  return { session, handlers, data }
}

function contextWith(session: () => MountedSession | undefined, options: Record<string, unknown>): Context {
  return {
    options,
    sessions: { current: session, list: () => [] },
    use: () => () => ({ status: "inactive" as const }),
    links: { open: vi.fn(), exists: () => false },
  } as unknown as Context
}

async function flush(times = 4): Promise<void> {
  for (let at = 0; at < times; at += 1) await new Promise((resolve) => setTimeout(resolve, 0))
}

describe("createFooterController", () => {
  it("loads history and exposes the latest changed turn (B)", async () => {
    const { session } = makeSession("s1", messages.data)
    const ctx = contextWith(() => session, { detail: "off" })
    let controller!: ReturnType<typeof createFooterController>
    const dispose = createRoot((stop) => {
      controller = createFooterController(ctx)
      return stop
    })
    await flush()

    const state = controller.state()
    expect(state?.turns).toHaveLength(1)
    expect(state?.selectedKey).toBe(state?.turns[0]?.key)
    expect(controller.filesFor(state!.turns[0]!)[0]?.path).toBe(".phase0-fixture-2.txt")
    dispose()
  })

  it("merges a live step into the owning turn", async () => {
    const list: unknown[] = [...messages.data]
    const { session, handlers } = makeSession("s2", list)
    const ctx = contextWith(() => session, { detail: "off" })
    let controller!: ReturnType<typeof createFooterController>
    const dispose = createRoot((stop) => {
      controller = createFooterController(ctx)
      return stop
    })
    await flush()

    list.push({ id: "msg_new", type: "assistant", time: { created: Date.now(), firstToken: Date.now(), streamed: Date.now(), completed: Date.now() } })
    handlers.get("session.step.ended")?.({
      created: Date.now(),
      data: { sessionID: "s2", assistantMessageID: "msg_new", files: ["src/new.ts"] },
    })

    const state = controller.state()
    expect(state?.turns).toHaveLength(1)
    expect(state?.turns[0]?.files.map((file) => file.path)).toContain("src/new.ts")
    dispose()
  })

  it("switches sessions without mixing ledgers", async () => {
    const a = makeSession("sa", messages.data)
    const b = makeSession("sb", [{ id: "u2", type: "user", time: { created: 1 } }, { id: "a2", type: "assistant", time: { created: 2, completed: 3 }, snapshot: { files: ["b.ts"] } }])
    const [current, setCurrent] = createSignal<MountedSession | undefined>(a.session)
    const ctx = contextWith(current, { detail: "off" })
    let controller!: ReturnType<typeof createFooterController>
    const dispose = createRoot((stop) => {
      controller = createFooterController(ctx)
      return stop
    })
    await flush()

    expect(controller.state()?.turns[0]?.files[0]?.path).toBe(".phase0-fixture-2.txt")
    setCurrent(b.session)
    await flush()

    const state = controller.state()
    expect(state?.key).toBe("sidecar\nsb")
    expect(state?.turns[0]?.files[0]?.path).toBe("b.ts")
    dispose()
  })

  it("marks a non-Git session unavailable", async () => {
    const { session } = makeSession("sf", messages.data, undefined, null)
    const ctx = contextWith(() => session, { detail: "off" })
    let controller!: ReturnType<typeof createFooterController>
    const dispose = createRoot((stop) => {
      controller = createFooterController(ctx)
      return stop
    })
    await flush()
    expect(controller.state()?.unavailable).toBe(true)
    dispose()
  })

  it("loads summary stats and opens the card (C)", async () => {
    const diff = vi.fn(async () => [
      { file: ".phase0-fixture-2.txt", patch: "@@", additions: 1, deletions: 0, status: "added" },
    ])
    const { session } = makeSession("sc", messages.data, diff)
    const ctx = contextWith(() => session, { detail: "onDemand", maxDetailRequests: 2 })
    let controller!: ReturnType<typeof createFooterController>
    const dispose = createRoot((stop) => {
      controller = createFooterController(ctx)
      return stop
    })
    await flush(8)

    expect(diff).toHaveBeenCalledTimes(1)
    const ready = controller.state()!.turns[0]!
    expect(ready.detail.status).toBe("ready")
    expect(controller.filesFor(ready)[0]).toMatchObject({ additions: 1, deletions: 0 })

    controller.toggle()
    await flush(2)
    expect(controller.state()?.expanded).toBe(true)
    expect(diff).toHaveBeenCalledTimes(1)
    dispose()
  })

  it("aborts an in-flight detail request when the session switches", async () => {
    const wait = deferred<[]>()
    const diff = vi.fn(async () => wait.promise)
    const a = makeSession("sd", messages.data, diff)
    const b = makeSession("se", messages.data)
    const [current, setCurrent] = createSignal<MountedSession | undefined>(a.session)
    const ctx = contextWith(current, { detail: "onDemand" })
    let controller!: ReturnType<typeof createFooterController>
    const dispose = createRoot((stop) => {
      controller = createFooterController(ctx)
      return stop
    })
    await flush()

    controller.toggle()
    await flush(2)
    expect(diff).toHaveBeenCalledTimes(1)
    setCurrent(b.session)
    await flush(4)

    expect(controller.state()?.key).toBe("sidecar\nse")
    dispose()
  })
})
