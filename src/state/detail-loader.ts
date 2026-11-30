import type { MountedSession } from "@opencode/plugin/gui"
import type { DetailState, FileChange, TurnRecord } from "../domain/types"
import type { DiffSource } from "../sources/types"

interface Job {
  session: MountedSession
  turn: TurnRecord
  key: string
  controller: AbortController
  timedOut: boolean
  resolve: (files: FileChange[]) => void
  reject: (error: unknown) => void
}

export interface DetailLoaderOptions {
  maxRequests: number
  timeoutMs?: number
  onUpdate: (sessionKey: string, turnKey: string, state: DetailState) => void
}

/**
 * Loads per-turn diff details with a small concurrency limit and a per-turn cache.
 *
 * The cache keeps only `FileChange` stats, never the patch. Requests abort when their session changes or the footer
 * closes, and a timeout becomes a retryable error state.
 */
export class DetailLoader {
  private readonly cache = new Map<string, DetailState>()
  private readonly promises = new Map<string, Promise<FileChange[]>>()
  private readonly active = new Map<string, Job>()
  private readonly queue: Job[] = []
  private readonly maxRequests: number
  private readonly timeoutMs: number

  constructor(
    private readonly diffSource: DiffSource,
    private readonly options: DetailLoaderOptions,
  ) {
    this.maxRequests = Math.max(1, options.maxRequests)
    this.timeoutMs = options.timeoutMs ?? 15_000
  }

  state(sessionKey: string, turnKey: string): DetailState {
    return this.cache.get(cacheKey(sessionKey, turnKey)) ?? { status: "idle" }
  }

  has(sessionKey: string, turnKey: string): boolean {
    const state = this.cache.get(cacheKey(sessionKey, turnKey))
    return state?.status === "ready" || state?.status === "loading"
  }

  /** Start (or reuse) a request. The returned promise resolves to the stats and never rejects for normal failures. */
  load(session: MountedSession, turn: TurnRecord, signal?: AbortSignal): Promise<FileChange[]> {
    const key = cacheKey(session.key, turn.key)
    const cached = this.cache.get(key)
    if (cached?.status === "ready") return Promise.resolve(cached.files)

    const pending = this.promises.get(key)
    if (pending) return pending
    if (signal?.aborted) return Promise.resolve([])

    const promise = new Promise<FileChange[]>((resolve, reject) => {
      const job: Job = {
        session,
        turn,
        key,
        controller: new AbortController(),
        timedOut: false,
        resolve,
        reject,
      }

      const onAbort = () => this.abortKey(key)
      signal?.addEventListener("abort", onAbort, { once: true })
      const cleanup = () => signal?.removeEventListener("abort", onAbort)
      const done = job.resolve
      const fail = job.reject
      job.resolve = (files) => {
        cleanup()
        done(files)
      }
      job.reject = (error) => {
        cleanup()
        fail(error)
      }

      this.set(job.session.key, job.turn.key, { status: "loading" })
      this.queue.push(job)
      this.drain()
    })

    this.promises.set(key, promise)
    void promise.finally(() => {
      if (this.promises.get(key) === promise) this.promises.delete(key)
    })
    return promise
  }

  /** Abort every request of a session and drop its cache. Called when the routed session changes. */
  abortSession(sessionKey: string): void {
    for (const [key, job] of this.active) {
      if (job.session.key === sessionKey) {
        this.active.delete(key)
        job.controller.abort()
        job.resolve([])
        this.set(job.session.key, job.turn.key, { status: "idle" })
      }
    }
    for (const key of [...this.cache.keys()]) {
      if (key.startsWith(`${sessionKey}\u0000`)) this.cache.delete(key)
    }
    for (let at = this.queue.length - 1; at >= 0; at -= 1) {
      const job = this.queue[at]
      if (job?.session.key === sessionKey) {
        this.queue.splice(at, 1)
        job.controller.abort()
        job.resolve([])
        this.set(job.session.key, job.turn.key, { status: "idle" })
      }
    }
    this.drain()
  }

  abortAll(): void {
    for (const job of [...this.active.values()]) {
      job.controller.abort()
      job.resolve([])
      this.set(job.session.key, job.turn.key, { status: "idle" })
    }
    this.active.clear()
    for (const job of this.queue.splice(0)) {
      job.controller.abort()
      job.resolve([])
      this.set(job.session.key, job.turn.key, { status: "idle" })
    }
    this.cache.clear()
  }

  private drain(): void {
    while (this.active.size < this.maxRequests && this.queue.length > 0) {
      const job = this.queue.shift()
      if (!job) return
      this.active.set(job.key, job)
      void this.run(job)
    }
  }

  private async run(job: Job): Promise<void> {
    const timer = setTimeout(() => {
      job.timedOut = true
      job.controller.abort()
    }, this.timeoutMs)

    try {
      const files = await this.diffSource.load(job.session, job.turn, job.controller.signal)
      if (job.timedOut) {
        this.set(job.session.key, job.turn.key, {
          status: "error",
          message: "Diff request timed out",
          retryable: true,
        })
      } else if (job.controller.signal.aborted) {
        this.set(job.session.key, job.turn.key, { status: "idle" })
      } else {
        this.set(job.session.key, job.turn.key, { status: "ready", files })
      }
      job.resolve(files)
    } catch (error) {
      if (job.timedOut) {
        this.set(job.session.key, job.turn.key, {
          status: "error",
          message: "Diff request timed out",
          retryable: true,
        })
      } else if (job.controller.signal.aborted) {
        this.set(job.session.key, job.turn.key, { status: "idle" })
      } else {
        this.set(job.session.key, job.turn.key, {
          status: "error",
          message: safeMessage(error),
          retryable: true,
        })
      }
      job.resolve([])
    } finally {
      clearTimeout(timer)
      this.active.delete(job.key)
      this.drain()
    }
  }

  private abortKey(key: string): void {
    const active = this.active.get(key)
    if (active) {
      this.active.delete(key)
      active.controller.abort()
      active.resolve([])
      this.set(active.session.key, active.turn.key, { status: "idle" })
    }
    const queued = this.queue.findIndex((job) => job.key === key)
    if (queued >= 0) {
      const [job] = this.queue.splice(queued, 1)
      if (job) {
        job.controller.abort()
        job.resolve([])
        this.set(job.session.key, job.turn.key, { status: "idle" })
      }
    }
    this.drain()
  }

  private set(sessionKey: string, turnKey: string, state: DetailState): void {
    this.cache.set(cacheKey(sessionKey, turnKey), state)
    this.options.onUpdate(sessionKey, turnKey, state)
  }
}

function cacheKey(sessionKey: string, turnKey: string): string {
  return `${sessionKey}\u0000${turnKey}`
}

function safeMessage(error: unknown): string {
  if (error instanceof Error) return error.message.slice(0, 200)
  return "Diff request failed"
}
