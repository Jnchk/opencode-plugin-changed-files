import { describe, expect, it } from "vitest"
import type { MountedSession } from "@opencode/plugin/gui"
import type { DetailState, TurnRecord } from "../domain/types"
import type { DiffSource } from "../sources/types"
import { DetailLoader } from "../state/detail-loader"

function session(key = "k"): MountedSession {
  return { id: "s1", key, directory: "/repo" } as unknown as MountedSession
}

function turn(key: string): TurnRecord {
  return { key, userMessageID: key, startedAt: 1, status: "complete", files: [], detail: { status: "idle" } }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe("DetailLoader", () => {
  it("moves idle -> loading -> ready and caches the stats", async () => {
    const states: DetailState[] = []
    let calls = 0
    const source: DiffSource = {
      load: async () => {
        calls += 1
        return [{ path: "a.ts", kind: "modify", additions: 1, deletions: 2, source: "diff" }]
      },
    }
    const loader = new DetailLoader(source, {
      maxRequests: 2,
      onUpdate: (_session, _turn, state) => states.push(state),
    })

    const files = await loader.load(session(), turn("u1"))
    expect(files).toHaveLength(1)
    expect(states.map((state) => state.status)).toEqual(["loading", "ready"])
    expect(loader.state("k", "u1").status).toBe("ready")

    await loader.load(session(), turn("u1"))
    expect(calls).toBe(1)
  })

  it("never runs more than the configured number of requests", async () => {
    let active = 0
    let maxActive = 0
    const source: DiffSource = {
      load: async () => {
        active += 1
        maxActive = Math.max(maxActive, active)
        await new Promise((resolve) => setTimeout(resolve, 10))
        active -= 1
        return []
      },
    }
    const loader = new DetailLoader(source, { maxRequests: 2, onUpdate: () => {} })
    await Promise.all([
      loader.load(session(), turn("u1")),
      loader.load(session(), turn("u2")),
      loader.load(session(), turn("u3")),
    ])
    expect(maxActive).toBe(2)
  })

  it("aborts a session's request and returns idle", async () => {
    const wait = deferred<never[]>()
    const source: DiffSource = {
      load: (_session, _turn, signal) =>
        new Promise((resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
          void wait.promise.then(resolve, reject)
        }),
    }
    const states: DetailState[] = []
    const loader = new DetailLoader(source, {
      maxRequests: 1,
      onUpdate: (_session, _turn, state) => states.push(state),
    })

    const pending = loader.load(session(), turn("u1"))
    await Promise.resolve()
    loader.abortSession("k")
    await expect(pending).resolves.toEqual([])
    expect(loader.state("k", "u1").status).toBe("idle")
  })

  it("times out into a retryable error", async () => {
    const source: DiffSource = {
      load: (_session, _turn, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")))
        }),
    }
    const states: DetailState[] = []
    const loader = new DetailLoader(source, {
      maxRequests: 1,
      timeoutMs: 20,
      onUpdate: (_session, _turn, state) => states.push(state),
    })

    await loader.load(session(), turn("u1"))
    expect(states.at(-1)).toMatchObject({ status: "error", retryable: true })
  })

  it("reports a normal failure as retryable", async () => {
    const source: DiffSource = {
      load: async () => {
        throw new Error("boom")
      },
    }
    const states: DetailState[] = []
    const loader = new DetailLoader(source, {
      maxRequests: 1,
      onUpdate: (_session, _turn, state) => states.push(state),
    })

    await loader.load(session(), turn("u1"))
    expect(states.at(-1)).toEqual({ status: "error", message: "boom", retryable: true })
  })

  it("reuses an in-flight promise for the same turn", async () => {
    let calls = 0
    const wait = deferred<[]>()
    const source: DiffSource = {
      load: async () => {
        calls += 1
        return wait.promise
      },
    }
    const loader = new DetailLoader(source, { maxRequests: 1, onUpdate: () => {} })
    const one = loader.load(session(), turn("u1"))
    const two = loader.load(session(), turn("u1"))
    wait.resolve([])
    await Promise.all([one, two])
    expect(calls).toBe(1)
  })
})
