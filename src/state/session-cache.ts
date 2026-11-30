import { createEffect, createSignal, onCleanup } from "solid-js"
import type { Context, MountedSession } from "@opencode/plugin/gui"
import { Changes } from "@opencode/plugin/gui/review"
import { isWindows, resolveConfig } from "../config"
import { mergeFiles } from "../domain/merge"
import { applyLiveEvent, mergeTurnLists } from "../domain/turns"
import type { LiveTurnEvent, PluginConfig, TurnRecord } from "../domain/types"
import { SessionDiffSource } from "../sources/diff"
import { MessageHistorySource } from "../sources/history"
import { SessionEventLiveSource } from "../sources/live"
import { NoopDiffSource } from "../sources/noop-diff"
import type { DiffSource } from "../sources/types"
import { DetailLoader } from "./detail-loader"
import {
  latestTurn,
  latestTurnWithFiles,
  limitTurns,
  reconcileSelection,
  selectedTurn,
  stepTurn,
} from "./selector"

export interface ActiveFooterState {
  key: string
  turns: TurnRecord[]
  selectedKey?: string
  expanded: boolean
  loading: boolean
  unavailable: boolean
  error?: string
}

interface SessionCache extends ActiveFooterState {
  directory: string
  historyLoaded: boolean
  syncing: boolean
  refreshing: boolean
  vcsProbed: boolean
  pending: LiveTurnEvent[]
  signature: string
}

export interface FooterController {
  state: () => ActiveFooterState | undefined
  config: PluginConfig
  toggle: () => void
  select: (key: string) => void
  previous: () => void
  next: () => void
  retry: () => void
  review: () => void
  openFile: (path: string) => void
  filesFor: (turn: TurnRecord) => TurnRecord["files"]
}

/**
 * App-layer controller for the footer.
 *
 * It owns one cache per session key (`server id\nsession id`), loads history once, buffers live events until history
 * is ready, and publishes a small immutable snapshot to the UI. The UI never calls the API.
 */
export function createFooterController(ctx: Context): FooterController {
  const config = resolveConfig(ctx.options)
  const diffSource: DiffSource = config.detail === "onDemand" ? new SessionDiffSource() : new NoopDiffSource()
  const changes = ctx.use(Changes)
  const [state, setState] = createSignal<ActiveFooterState | undefined>()

  const caches = new Map<string, SessionCache>()
  const fileCache = new WeakMap<TurnRecord, TurnRecord["files"]>()

  let current: SessionCache | undefined
  let unsubscribe: (() => void) | undefined
  let generation = 0
  let refreshTimer: ReturnType<typeof setTimeout> | undefined
  const connections = new Map<string, boolean>()

  const options = () => ({ directory: current?.directory, caseInsensitive: isWindows() })

  const loader = new DetailLoader(diffSource, {
    maxRequests: config.maxDetailRequests,
    onUpdate: (sessionKey, turnKey, detail) => {
      const cache = caches.get(sessionKey)
      if (!cache) return
      const index = cache.turns.findIndex((turn) => turn.key === turnKey)
      if (index < 0) return
      const turn = cache.turns[index]
      if (!turn) return
      cache.turns[index] = { ...turn, detail }
      if (current === cache) publish()
    },
  })

  function debug(...args: unknown[]): void {
    if (config.debug) console.debug("[changed-files]", ...args)
  }

  function publish(): void {
    const cache = current
    if (!cache) {
      setState(undefined)
      return
    }
    setState({
      key: cache.key,
      turns: [...cache.turns],
      selectedKey: cache.selectedKey,
      expanded: cache.expanded,
      loading: cache.loading,
      unavailable: cache.unavailable,
      ...(cache.error ? { error: cache.error } : {}),
    })
  }

  function getCache(session: MountedSession): SessionCache {
    let cache = caches.get(session.key)
    if (!cache) {
      if (caches.size >= 8) {
        for (const key of caches.keys()) {
          if (key !== current?.key) {
            caches.delete(key)
            break
          }
        }
      }
      cache = {
        key: session.key,
        directory: session.directory,
        turns: [],
        expanded: false,
        loading: false,
        unavailable: false,
        historyLoaded: false,
        syncing: false,
        refreshing: false,
        vcsProbed: false,
        pending: [],
        signature: "",
      }
      caches.set(session.key, cache)
    } else {
      cache.directory = session.directory
    }
    return cache
  }

  function activate(session: MountedSession): void {
    if (current?.key === session.key) {
      current.directory = session.directory
      return
    }

    if (current) {
      loader.abortSession(current.key)
      unsubscribe?.()
      unsubscribe = undefined
    }

    generation += 1
    const mine = generation
    const cache = getCache(session)
    cache.expanded = false
    current = cache
    subscribe(session, cache, mine)
    probeVcs(session, cache, mine)
    publish()

    if (!cache.historyLoaded && !cache.syncing) {
      void loadHistory(session, cache, mine)
    } else if (cache.historyLoaded) {
      ensureDetail(session, cache)
    }
  }

  function deactivate(): void {
    generation += 1
    if (current) loader.abortSession(current.key)
    unsubscribe?.()
    unsubscribe = undefined
    current = undefined
    setState(undefined)
  }

  function subscribe(session: MountedSession, cache: SessionCache, mine: number): void {
    const live = new SessionEventLiveSource()
    unsubscribe = live.subscribe(session, (event) => {
      if (mine !== generation) return
      if (!cache.historyLoaded) {
        cache.pending.push(event)
        return
      }
      applyLive(session, cache, event)
      scheduleRefresh(session, cache, mine)
    })
  }

  function applyLive(session: MountedSession, cache: SessionCache, event: LiveTurnEvent): void {
    const previous = cache.turns
    const previousDefault = latestTurnWithFiles(previous)?.key
    const messages = session.server.data.session.message.list(session.id)
    const next = applyLiveEvent(previous, event, messages, options())
    cache.turns = limitTurns(next, config.maxTurns)
    cache.selectedKey = reconcileSelection(previous, cache.turns, cache.selectedKey, previousDefault)
    debug("live", event.status, event.files.length)
    if (current === cache) publish()
    ensureDetail(session, cache)
    if (config.autoLoadDetail) autoLoad(session, cache)
  }

  async function loadHistory(session: MountedSession, cache: SessionCache, mine: number): Promise<void> {
    cache.syncing = true
    cache.loading = true
    cache.error = undefined
    publish()

    const source = new MessageHistorySource({ directory: session.directory, caseInsensitive: isWindows() })
    try {
      const history = await source.load(session)
      if (mine !== generation) return
      const previous = cache.turns
      const previousDefault = latestTurnWithFiles(previous)?.key
      const merged = mergeTurnLists(previous, history, options(), session.server.data.session.message.list(session.id))
      cache.turns = limitTurns(merged, config.maxTurns)
      cache.historyLoaded = true
      cache.syncing = false
      cache.loading = false
      cache.error = undefined
      cache.selectedKey = reconcileSelection(previous, cache.turns, cache.selectedKey, previousDefault)

      if (cache.pending.length > 0) {
        const messages = session.server.data.session.message.list(session.id)
        const buffered = cache.pending.splice(0)
        for (const event of buffered) {
          const before = cache.turns
          const beforeDefault = latestTurnWithFiles(before)?.key
          cache.turns = limitTurns(applyLiveEvent(before, event, messages, options()), config.maxTurns)
          cache.selectedKey = reconcileSelection(before, cache.turns, cache.selectedKey, beforeDefault)
        }
      }

      if (!cache.selectedKey) {
        cache.selectedKey = latestTurnWithFiles(cache.turns)?.key ?? latestTurn(cache.turns)?.key
      }

      const messages = session.server.data.session.message.list(session.id)
      cache.signature = signatureOf(messages)
      debug("history", cache.turns.length, "turns")
      if (current === cache) publish()
      ensureDetail(session, cache)
      if (config.autoLoadDetail) autoLoad(session, cache)
    } catch {
      if (mine !== generation) return
      cache.syncing = false
      cache.historyLoaded = true
      cache.loading = false
      cache.error = "Could not load changed files"
      if (cache.pending.length > 0) {
        const messages = session.server.data.session.message.list(session.id)
        for (const event of cache.pending.splice(0)) {
          cache.turns = limitTurns(applyLiveEvent(cache.turns, event, messages, options()), config.maxTurns)
        }
      }
      cache.selectedKey = latestTurnWithFiles(cache.turns)?.key ?? latestTurn(cache.turns)?.key
      if (current === cache) publish()
    }
  }

  function scheduleRefresh(session: MountedSession, cache: SessionCache, mine: number): void {
    if (refreshTimer) clearTimeout(refreshTimer)
    refreshTimer = setTimeout(() => {
      refreshTimer = undefined
      if (mine !== generation || !cache.historyLoaded) return
      void refreshHistory(session, cache, mine)
    }, 250)
  }

  async function refreshHistory(session: MountedSession, cache: SessionCache, mine: number): Promise<void> {
    if (cache.refreshing) return
    cache.refreshing = true
    const source = new MessageHistorySource({ directory: session.directory, caseInsensitive: isWindows() })
    try {
      const history = await source.load(session)
      if (mine !== generation) return
      const previous = cache.turns
      const previousDefault = latestTurnWithFiles(previous)?.key
      cache.turns = limitTurns(mergeTurnLists(previous, history, options(), session.server.data.session.message.list(session.id)), config.maxTurns)
      cache.selectedKey = reconcileSelection(previous, cache.turns, cache.selectedKey, previousDefault)
      cache.signature = signatureOf(session.server.data.session.message.list(session.id))
      if (current === cache) publish()
    } catch {
      // Live updates remain valid; a failed background refresh is not shown.
    } finally {
      cache.refreshing = false
    }
  }

  function probeVcs(session: MountedSession, cache: SessionCache, mine: number): void {
    if (cache.vcsProbed) return
    cache.vcsProbed = true

    const info = readVcsInfo(session)
    if (info) {
      setUnavailable(cache, info.provider !== "git", mine)
      return
    }

    void session.server.client.vcs
      .get({ location: { directory: session.directory } })
      .then((result) => {
        if (mine !== generation) return
        setUnavailable(cache, result?.data?.provider !== "git", mine)
      })
      .catch((error: unknown) => {
        if (mine !== generation) return
        if (statusOf(error) === 404) setUnavailable(cache, true, mine)
      })
  }

  function readVcsInfo(session: MountedSession): { provider?: string } | undefined {
    try {
      return session.server.data.location.vcs.info(session.location)
    } catch {
      return undefined
    }
  }

  function setUnavailable(cache: SessionCache, unavailable: boolean, mine: number): void {
    if (mine !== generation || cache.unavailable === unavailable) return
    cache.unavailable = unavailable
    if (current === cache) publish()
  }

  function turnFor(cache: SessionCache): TurnRecord | undefined {
    return selectedTurn(cache.turns, cache.selectedKey)
  }

  function ensureDetail(session: MountedSession, cache: SessionCache): void {
    if (config.detail !== "onDemand") return
    const turn = turnFor(cache)
    if (!turn) return
    if (turn.detail.status !== "idle") return
    if (turn.files.length === 0) return
    void loader.load(session, turn)
  }

  function autoLoad(session: MountedSession, cache: SessionCache): void {
    for (const turn of cache.turns.slice(-config.maxDetailRequests)) {
      if (turn.files.length === 0) continue
      if (turn.detail.status !== "idle") continue
      void loader.load(session, turn)
    }
  }

  function withSession(action: (session: MountedSession, cache: SessionCache) => void): void {
    const session = ctx.sessions.current()
    if (!session) return
    if (current?.key !== session.key) activate(session)
    const cache = caches.get(session.key)
    if (!cache) return
    action(session, cache)
  }

  function toggle(): void {
    withSession((session, cache) => {
      cache.expanded = !cache.expanded
      publish()
      if (cache.expanded) ensureDetail(session, cache)
    })
  }

  function select(key: string): void {
    withSession((session, cache) => {
      if (!cache.turns.some((turn) => turn.key === key)) return
      cache.selectedKey = key
      publish()
      ensureDetail(session, cache)
    })
  }

  function move(delta: number): void {
    withSession((session, cache) => {
      const key = stepTurn(cache.turns, cache.selectedKey, delta)
      if (!key) return
      cache.selectedKey = key
      publish()
      ensureDetail(session, cache)
    })
  }

  function retry(): void {
    withSession((session, cache) => {
      const turn = turnFor(cache)
      if (!turn) return
      const index = cache.turns.findIndex((item) => item.key === turn.key)
      if (index >= 0) cache.turns[index] = { ...turn, detail: { status: "idle" } }
      publish()
      void loader.load(session, turn)
    })
  }

  function filesFor(turn: TurnRecord): TurnRecord["files"] {
    const cached = fileCache.get(turn)
    if (cached) return cached
    const files = turn.detail.status !== "ready" ? turn.files : mergeFiles(turn.files, turn.detail.files, options())
    fileCache.set(turn, files)
    return files
  }

  function openFile(path: string): void {
    withSession((session) => {
      const live = changes()
      if (live.status === "active") {
        live.value.focus(session, path)
        return
      }
      ctx.links.open({ href: path, session, exact: true })
    })
  }

  function review(): void {
    withSession((session) => {
      const live = changes()
      if (live.status === "active") {
        live.value.open(session)
        return
      }
      ctx.links.open({ href: session.directory, session })
    })
  }

  // Session routing drives activation. Reading the message list in its own effect re-syncs history when the synced
  // transcript grows, without re-grouping on every token.
  createEffect(() => {
    const session = ctx.sessions.current()
    if (!session) {
      deactivate()
      return
    }
    activate(session)
  })

  createEffect(() => {
    const session = ctx.sessions.current()
    if (!session) return
    const messages = session.server.data.session.message.list(session.id)
    const signature = signatureOf(messages)
    const cache = caches.get(session.key)
    if (!cache || !cache.historyLoaded) return
    if (cache.signature === signature) return
    cache.signature = signature
    scheduleRefresh(session, cache, generation)
  })

  createEffect(() => {
    const session = ctx.sessions.current()
    if (!session) return
    const connected = session.server.connected
    const cache = caches.get(session.key)
    if (!cache) return
    const previous = connections.get(session.key)
    connections.set(session.key, connected)
    if (previous === false && connected && cache.historyLoaded) {
      scheduleRefresh(session, cache, generation)
    }
  })

  onCleanup(() => {
    if (refreshTimer) clearTimeout(refreshTimer)
    loader.abortAll()
    unsubscribe?.()
  })

  return {
    state,
    config,
    toggle,
    select,
    previous: () => move(-1),
    next: () => move(1),
    retry,
    review,
    openFile,
    filesFor,
  }
}

function signatureOf(messages: readonly { id: string }[]): string {
  return `${messages.length}:${messages[messages.length - 1]?.id ?? ""}`
}

function statusOf(error: unknown): number | undefined {
  if (!error || typeof error !== "object") return undefined
  const record = error as Record<string, unknown>
  if (typeof record.status === "number") return record.status
  if (typeof record.statusCode === "number") return record.statusCode
  return undefined
}

