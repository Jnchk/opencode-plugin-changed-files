import { For, Show, onMount } from "solid-js"
import type { FileChange, TurnRecord } from "../domain/types"
import { EmptyState } from "./empty"
import { FileRow } from "./file-row"
import { styles } from "./styles"
import type { Translate } from "./view"

const MAX_ROWS = 200

export function TurnList(props: {
  turns: readonly TurnRecord[]
  selected: TurnRecord
  selectedIndex: number
  files: readonly FileChange[]
  detailMode: "off" | "onDemand"
  loading: boolean
  detailLoading: boolean
  unavailable: boolean
  error?: string
  t: Translate
  onPrevious: () => void
  onNext: () => void
  onRetry: () => void
  onReview: () => void
  onFile: (path: string) => void
  onClose: () => void
  cardRef?: (element: HTMLDivElement) => void
}) {
  let closeRef: HTMLButtonElement | undefined
  onMount(() => closeRef?.focus())

  const visible = () => props.files.slice(0, MAX_ROWS)
  const more = () => Math.max(0, props.files.length - visible().length)
  const atStart = () => props.selectedIndex <= 0
  const atEnd = () => props.selectedIndex >= props.turns.length - 1

  return (
    <div
      id="changed-files-card"
      ref={props.cardRef}
      class="ocf-card"
      style={styles.card}
    >
      <div style={styles.cardHeader}>
        <span style={styles.cardTitle}>{props.t("footer.title")}</span>
        <span style={styles.cardCounter}>
          · {props.t("footer.turn", { index: props.selectedIndex + 1, total: props.turns.length })}
        </span>
        <span style={styles.spacer} />
        <button
          type="button"
          class="ocf-icon"
          style={styles.iconButton}
          aria-label={props.t("footer.previous")}
          disabled={atStart()}
          onClick={props.onPrevious}
        >
          ‹
        </button>
        <button
          type="button"
          class="ocf-icon"
          style={styles.iconButton}
          aria-label={props.t("footer.next")}
          disabled={atEnd()}
          onClick={props.onNext}
        >
          ›
        </button>
        <button
          ref={(element) => (closeRef = element)}
          type="button"
          class="ocf-icon"
          style={styles.iconButton}
          aria-label={props.t("footer.collapse")}
          aria-expanded={true}
          aria-controls="changed-files-card"
          onClick={props.onClose}
        >
          ×
        </button>
      </div>

      <div style={styles.cardList}>
        <Show when={props.error && props.files.length > 0}>
          <div style={styles.error} role="alert">
            <span>{props.t("footer.error")}</span>
            <button type="button" class="ocf-action" style={styles.action} onClick={props.onRetry}>
              {props.t("footer.retry")}
            </button>
          </div>
        </Show>

        <Show when={props.detailLoading && props.files.length > 0}>
          <div style={styles.empty} aria-live="polite">
            {props.t("footer.loading")}
          </div>
        </Show>

        <Show
          when={props.files.length > 0}
          fallback={
            <EmptyState
              unavailable={props.unavailable}
              loading={props.loading}
              error={props.error}
              t={props.t}
              onRetry={props.onRetry}
            />
          }
        >
          <For each={visible()}>
            {(file) => (
              <FileRow file={file} detailMode={props.detailMode} t={props.t} onOpen={props.onFile} />
            )}
          </For>
          <Show when={more() > 0}>
            <div style={styles.empty}>{props.t("footer.andMore", { count: more() })}</div>
          </Show>
        </Show>
      </div>

      <div style={styles.cardFooter}>
        <button type="button" class="ocf-action" style={styles.action} onClick={props.onReview}>
          {props.t("footer.review")}
        </button>
      </div>
    </div>
  )
}
