import { For, Show } from "solid-js"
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
.ocf-action:hover {
  background: color-mix(in oklab, currentColor 8%, transparent);
}
.ocf-row:focus-visible,
.ocf-icon:focus-visible,
.ocf-action:focus-visible {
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
@media (prefers-reduced-motion: reduce) {
  .ocf-skeleton { animation: none; }
}
@keyframes opencode-changed-files-pulse {
  50% { opacity: 0.45; }
}
`

export function FooterView(props: FooterViewProps) {
  const summary = () => {
    if (props.unavailable) return props.t("footer.unavailable")
    if (props.files.length === 0) return props.t("footer.empty")
    return props.plural("footer.summary", props.files.length)
  }

  return (
    <div style={styles.footer}>
      <style>{css}</style>
      <Show
        when={props.expanded && props.selected}
        fallback={
          <div style={styles.bar}>
            <button
              type="button"
              style={styles.summaryButton}
              aria-expanded={false}
              aria-controls="changed-files-panel"
              aria-label={props.t("footer.expand")}
              onClick={props.onToggle}
            >
              <span style={styles.dot} aria-hidden="true" />
              <span style={styles.summaryText}>{summary()}</span>
              <Show when={props.files.length > 0}>
                <span style={styles.summaryFiles}>
                  <For each={props.files.slice(0, 3)}>
                    {(file) => (
                      <span style={styles.summaryFile} title={file.path}>
                        {file.path}
                        <Show when={props.detailMode === "onDemand" ? formatStats(file, props.t) : undefined}>
                          <span style={styles.stats}> {formatStats(file, props.t)}</span>
                        </Show>
                      </span>
                    )}
                  </For>
                </span>
              </Show>
            </button>
            <Show when={props.files.length > 0}>
              <button type="button" class="ocf-action" style={styles.action} onClick={props.onReview}>
                {props.t("footer.review")}
              </button>
            </Show>
          </div>
        }
      >
        <TurnList
          turns={props.turns}
          selected={props.selected!}
          selectedIndex={props.selectedIndex}
          files={props.files}
          detailMode={props.detailMode}
          loading={props.loading}
          detailLoading={props.selected?.detail.status === "loading"}
          error={props.selected?.detail.status === "error" ? props.selected.detail.message : props.error}
          t={props.t}
          onPrevious={props.onPrevious}
          onNext={props.onNext}
          onRetry={props.onRetry}
          onReview={props.onReview}
          onFile={props.onFile}
          onClose={props.onToggle}
        />
      </Show>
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
        const hasContent = () =>
          files().length > 0 || state().unavailable || controller.config.showWhenEmpty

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
