import { For, Show } from "solid-js"
import { styles } from "./styles"
import type { Translate } from "./view"

export function EmptyState(props: {
  unavailable: boolean
  loading: boolean
  error?: string
  t: Translate
  onRetry: () => void
}) {
  return (
    <Show
      when={!props.loading && !props.error && !props.unavailable}
      fallback={
        <Show
          when={!props.loading}
          fallback={
            <div aria-label={props.t("footer.loading")} aria-busy="true">
              <For each={[0, 1, 2]}>
                {() => <div class="ocf-skeleton" style={styles.skeletonRow} />}
              </For>
            </div>
          }
        >
          <Show
            when={!props.error}
            fallback={
              <div style={styles.error} role="alert">
                <span>{props.t("footer.error")}</span>
                <button type="button" class="ocf-action" style={styles.action} onClick={props.onRetry}>
                  {props.t("footer.retry")}
                </button>
              </div>
            }
          >
            <div style={styles.empty}>{props.t("footer.unavailable")}</div>
          </Show>
        </Show>
      }
    >
      <div style={styles.empty}>{props.t("footer.empty")}</div>
    </Show>
  )
}
