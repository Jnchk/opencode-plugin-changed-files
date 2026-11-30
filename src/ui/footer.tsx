import { For, Show, createEffect, on, onCleanup, onMount } from "solid-js"
import { usePlugin } from "@opencode/plugin/gui"
import type { definition } from "../definition"
import type { TurnRecord } from "../domain/types"
import { createFooterController } from "../state/session-cache"
import { selectedTurn, turnIndex } from "../state/selector"
import { styles } from "./styles"
import { TurnList } from "./turn-list"
import { formatStats, type FooterViewProps } from "./view"

const css = `
.ocf-row:hover,
.ocf-icon:hover:not(:disabled),
.ocf-action:hover,
.ocf-pill-main:hover {
  background: color-mix(in oklab, currentColor 8%, transparent);
}
.ocf-row:focus-visible,
.ocf-icon:focus-visible,
.ocf-action:focus-visible,
.ocf-pill-main:focus-visible {
  outline: 2px solid var(--v2-border-focus, #58a6ff);
  outline-offset: -2px;
}
.ocf-icon:disabled {
  opacity: 0.35;
  cursor: default;
}
.ocf-skeleton {
  animation: opencode-changed-files-pulse 1.4s ease-in-out infinite;
}
.ocf-shell.ocf-attached {
  display: block !important;
  min-height: 0 !important;
  padding: 0 !important;
  pointer-events: auto !important;
}
.ocf-shell.ocf-attached .ocf-pill {
  position: relative !important;
  left: auto !important;
  bottom: auto !important;
  width: 100% !important;
  max-width: none !important;
  height: 36px !important;
  padding: 0 10px !important;
  border: none !important;
  border-top: 1px solid color-mix(in oklab, currentColor 12%, transparent) !important;
  border-radius: 0 !important;
  background: transparent !important;
  box-shadow: none !important;
}
@media (prefers-reduced-motion: reduce) {
  .ocf-skeleton { animation: none; }
}
@keyframes opencode-changed-files-pulse {
  50% { opacity: 0.45; }
}
`

export function FooterView(props: FooterViewProps) {
  let shellRef: HTMLDivElement | undefined
  let pillRef: HTMLDivElement | undefined
  let summaryRef: HTMLButtonElement | undefined
  let cardRef: HTMLDivElement | undefined
  let dialogRef: HTMLDialogElement | undefined
  let capsuleRef: HTMLElement | undefined
  let originalParent: Node | null | undefined
  let suppressUntil = 0

  const handleToggle = () => {
    if (Date.now() < suppressUntil) return
    props.onToggle()
  }

  const handleReview = () => {
    props.onReview()
    if (props.expanded) props.onToggle()
  }

  const handleFile = (path: string) => {
    props.onFile(path)
    if (props.expanded) props.onToggle()
  }

  const positionDialog = () => {
    const dialog = dialogRef
    const pill = pillRef
    if (!dialog || !pill) return
    const pillRect = pill.getBoundingClientRect()
    if (pillRect.width <= 0) return
    const composer = capsuleRef ? findComposer() : undefined
    const top = composer ? composer.getBoundingClientRect().top - 36 : pillRect.top
    const width = Math.min(Math.max(320, pillRect.width), 760, window.innerWidth - 32)
    dialog.style.left = `${pillRect.left + pillRect.width / 2}px`
    dialog.style.width = `${width}px`
    dialog.style.bottom = `${window.innerHeight - top + 8}px`
  }

  const findComposer = (): HTMLElement | undefined => {
    const nodes = document.querySelectorAll<HTMLElement>(
      'textarea, [contenteditable="true"], [role="textbox"]',
    )
    let best: HTMLElement | undefined
    let bestBottom = -Infinity
    for (const node of nodes) {
      const rect = node.getBoundingClientRect()
      if (rect.width < 200 || rect.height < 20) continue
      if (rect.bottom < window.innerHeight * 0.55 || rect.bottom > window.innerHeight) continue
      if (node.closest('[aria-hidden="true"]')) continue
      if (rect.bottom > bestBottom) {
        best = node
        bestBottom = rect.bottom
      }
    }
    return best
  }

  const findChatColumn = (composer: HTMLElement): { left: number; width: number } | undefined => {
    const viewport = window.innerWidth
    let node = composer.parentElement
    let best: { left: number; width: number } | undefined
    while (node && node !== document.body) {
      const rect = node.getBoundingClientRect()
      const valid = rect.width > 200 && rect.left >= 120 && rect.right <= viewport + 1
      const excludesSidePanel = !props.sideOpen || rect.right < viewport - 8
      if (valid && excludesSidePanel) {
        if (!best || rect.width > best.width) best = { left: rect.left, width: rect.width }
      }
      node = node.parentElement
    }
    return best
  }

  const findComposerCapsule = (composer: HTMLElement): HTMLElement | undefined => {
    const input = composer.getBoundingClientRect()
    let node = composer.parentElement
    while (node && node !== document.body) {
      const rect = node.getBoundingClientRect()
      if (rect.width >= input.width - 1 && rect.bottom >= input.bottom - 4 && rect.height > input.height) {
        const style = window.getComputedStyle(node)
        const radius = parseFloat(style.borderTopLeftRadius) || 0
        if (radius >= 8 && rect.width <= input.width + 140) return node
      }
      node = node.parentElement
    }
    return undefined
  }

  const attachToComposer = (): boolean => {
    const shell = shellRef
    const pill = pillRef
    if (!shell || !pill) return false
    const composer = findComposer()
    const capsule = composer ? findComposerCapsule(composer) : undefined
    if (!capsule) {
      if (originalParent?.isConnected && shell.parentElement !== originalParent) {
        originalParent.appendChild(shell)
      }
      capsuleRef = undefined
      shell.classList.remove("ocf-attached")
      return false
    }

    if (!originalParent) originalParent = shell.parentElement
    if (shell.parentElement !== capsule) capsule.appendChild(shell)
    capsuleRef = capsule
    shell.classList.add("ocf-attached")
    return true
  }

  let composerObserver: ResizeObserver | undefined
  let layoutFrame: number | undefined
  let syncTimer: ReturnType<typeof setInterval> | undefined

  const syncPill = () => {
    const pill = pillRef
    if (!pill) return
    if (attachToComposer()) return

    const composer = findComposer()
    if (!composer) {
      pill.style.position = ""
      pill.style.left = ""
      pill.style.width = ""
      pill.style.maxWidth = ""
      pill.style.bottom = ""
      return
    }

    const rect = composer.getBoundingClientRect()
    if (rect.width < 200) return
    const column = findChatColumn(composer)
    const width = column
      ? Math.min(column.width, window.innerWidth - 24)
      : Math.min(rect.width + 16, window.innerWidth - 24)
    const center = rect.left + rect.width / 2
    const left = Math.min(Math.max(12, center - width / 2), window.innerWidth - width - 12)
    pill.style.position = "fixed"
    pill.style.left = `${left}px`
    pill.style.width = `${Math.max(320, width)}px`
    pill.style.maxWidth = "none"
    pill.style.bottom = "10px"
  }

  const scheduleSync = () => {
    if (layoutFrame !== undefined) return
    const run = () => {
      layoutFrame = undefined
      syncPill()
      if (props.expanded) positionDialog()
    }
    if (typeof requestAnimationFrame === "function") {
      layoutFrame = requestAnimationFrame(run)
    } else {
      layoutFrame = setTimeout(run, 0) as unknown as number
    }
  }

  const observeComposer = () => {
    composerObserver?.disconnect()
    composerObserver = undefined
    const composer = findComposer()
    if (composer && typeof ResizeObserver === "function") {
      composerObserver = new ResizeObserver(() => scheduleSync())
      composerObserver.observe(composer)
    }
    scheduleSync()
  }

  createEffect(() => {
    const dialog = dialogRef
    if (!dialog) return
    if (props.expanded) {
      if (!dialog.open && typeof dialog.show === "function") dialog.show()
      queueMicrotask(positionDialog)
    } else if (dialog.open && typeof dialog.close === "function") {
      dialog.close()
    }
  })

  createEffect(
    on(
      () => props.expanded,
      (expanded, previous) => {
        if (!expanded && previous) queueMicrotask(() => summaryRef?.focus())
        if (!expanded) return

        const onPointerDown = (event: PointerEvent) => {
          const target = event.target as Node | null
          if (target && cardRef?.contains(target)) return
          suppressUntil = Date.now() + 150
          props.onToggle()
        }
        const onKeyDown = (event: KeyboardEvent) => {
          if (event.key === "Escape") {
            event.preventDefault()
            props.onToggle()
          }
        }

        document.addEventListener("pointerdown", onPointerDown, true)
        document.addEventListener("keydown", onKeyDown)
        queueMicrotask(positionDialog)
        onCleanup(() => {
          document.removeEventListener("pointerdown", onPointerDown, true)
          document.removeEventListener("keydown", onKeyDown)
        })
      },
    ),
  )

  createEffect(() => {
    // A session switch or a new turn can rebuild the screen and its composer.
    props.turns.length
    props.selected?.key
    observeComposer()
  })

  onMount(() => {
    const onResize = () => scheduleSync()
    window.addEventListener("resize", onResize)
    observeComposer()
    syncTimer = setInterval(scheduleSync, 300)
    onCleanup(() => {
      window.removeEventListener("resize", onResize)
      composerObserver?.disconnect()
      if (syncTimer) clearInterval(syncTimer)
      if (layoutFrame !== undefined) {
        if (typeof cancelAnimationFrame === "function") cancelAnimationFrame(layoutFrame)
        else clearTimeout(layoutFrame)
      }
      if (shellRef && originalParent?.isConnected && shellRef.parentElement !== originalParent) {
        originalParent.appendChild(shellRef)
      }
    })
  })

  const summary = () => {
    if (props.unavailable) return props.t("footer.unavailable")
    if (props.files.length === 0) return props.t("footer.empty")
    return props.plural("footer.summary", props.files.length)
  }

  const summaryFiles = () => {
    const stats = props.files.filter(
      (file) => file.additions !== undefined || file.deletions !== undefined || file.binary,
    )
    const rest = props.files.filter((file) => !stats.includes(file))
    return [...stats, ...rest].slice(0, 2)
  }

  return (
    <div ref={(element) => (shellRef = element)} class="ocf-shell" style={styles.shell}>
      <style>{css}</style>
      <div ref={(element) => (pillRef = element)} class="ocf-pill" style={styles.pill}>
        <button
          ref={(element) => (summaryRef = element)}
          type="button"
          class="ocf-pill-main"
          style={styles.pillMain}
          aria-expanded={props.expanded}
          aria-controls="changed-files-card"
          aria-label={props.expanded ? props.t("footer.collapse") : props.t("footer.expand")}
          onClick={handleToggle}
        >
          <span style={styles.dot} aria-hidden="true" />
          <span style={styles.summaryText}>{summary()}</span>
          <Show when={props.files.length > 0}>
            <span style={styles.pillFiles}>
              <For each={summaryFiles()}>
                {(file) => (
                  <span style={styles.pillFile} title={file.path}>
                    <span style={styles.pillFileName}>{file.path}</span>
                    <Show when={props.detailMode === "onDemand" ? formatStats(file, props.t) : undefined}>
                      <span style={styles.stats}>{formatStats(file, props.t)}</span>
                    </Show>
                  </span>
                )}
              </For>
            </span>
          </Show>
          <span style={styles.chevron} aria-hidden="true">
            {props.expanded ? "⌃" : "⌄"}
          </span>
        </button>
        <Show when={props.files.length > 0}>
          <button type="button" class="ocf-action" style={styles.action} onClick={handleReview}>
            {props.t("footer.review")}
          </button>
        </Show>
      </div>

      <dialog
        ref={(element) => (dialogRef = element)}
        class="ocf-dialog"
        style={styles.dialog}
        aria-label={props.t("footer.title")}
        onCancel={(event) => event.preventDefault()}
      >
        <Show when={props.expanded && props.selected}>
          <TurnList
            turns={props.turns}
            selected={props.selected!}
            selectedIndex={props.selectedIndex}
            files={props.files}
            detailMode={props.detailMode}
            loading={props.loading}
            detailLoading={props.selected?.detail.status === "loading"}
            unavailable={props.unavailable}
            error={props.selected?.detail.status === "error" ? props.selected.detail.message : props.error}
            t={props.t}
            onPrevious={props.onPrevious}
            onNext={props.onNext}
            onRetry={props.onRetry}
            onReview={handleReview}
            onFile={handleFile}
            onClose={props.onToggle}
            cardRef={(element) => (cardRef = element)}
          />
        </Show>
      </dialog>
    </div>
  )
}

export function ChangedFilesFooter() {
  const ctx = usePlugin<typeof definition>()
  const controller = createFooterController(ctx)

  return (
    <Show when={controller.state()}>
      {(state) => {
        const turns = () => state().turns
        const selected = (): TurnRecord | undefined => selectedTurn(turns(), state().selectedKey)
        const files = () => {
          const turn = selected()
          return turn ? controller.filesFor(turn) : []
        }
        const hasContent = () => files().length > 0 || state().unavailable || controller.config.showWhenEmpty

        return (
          <Show when={hasContent()}>
            <FooterView
              turns={turns()}
              selected={selected()}
              selectedIndex={turnIndex(turns(), state().selectedKey)}
              files={files()}
              expanded={state().expanded}
              detailMode={controller.config.detail}
              unavailable={state().unavailable}
              loading={state().loading}
              error={state().error}
              showWhenEmpty={controller.config.showWhenEmpty}
              sideOpen={(() => {
                const session = ctx.sessions.current()
                return session ? ctx.layout.side.opened(session) : false
              })()}
              t={(key, params) => ctx.t(key, params)}
              plural={(key, count) => ctx.plural(key, count)}
              onToggle={controller.toggle}
              onPrevious={controller.previous}
              onNext={controller.next}
              onRetry={controller.retry}
              onReview={controller.review}
              onFile={controller.openFile}
            />
          </Show>
        )
      }}
    </Show>
  )
}
