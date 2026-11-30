import { Show } from "solid-js"
import type { FileChange } from "../domain/types"
import { styles } from "./styles"
import { formatStats, kindLabel, type Translate } from "./view"

export function FileRow(props: {
  file: FileChange
  detailMode: "off" | "onDemand"
  t: Translate
  onOpen: (path: string) => void
}) {
  const stats = () => (props.detailMode === "onDemand" ? formatStats(props.file, props.t) : undefined)

  return (
    <button
      type="button"
      class="ocf-row"
      style={styles.fileRow}
      title={props.file.path}
      onClick={() => props.onOpen(props.file.path)}
    >
      <span style={styles.filePath}>{props.file.path}</span>
      <Show when={stats()}>
        <span class="ocf-stats" style={styles.stats}>
          {stats()}
        </span>
      </Show>
      <Show when={props.detailMode === "onDemand"}>
        <span style={styles.kind}>{kindLabel(props.file, props.t)}</span>
      </Show>
    </button>
  )
}
