# Regression matrix

Scope: Phase B (`detail: "off"`) and Phase C (`detail: "onDemand"`). Status is updated at the end of each phase.

Legend: **E2E** = observed in OpenCode Desktop 2.4.3; **unit** = automated test; **code** = implemented with an
explicit fallback, not reproduced in the desktop app yet.

| Scenario | B | C | Status |
| --- | --- | --- | --- |
| History backfill | required | required | Pass (E2E + unit). The footer loads older message pages until the latest turn has snapshot files. |
| Live update | required | required | Pass (E2E + unit). The pill's file count and rows changed while the session ran. |
| Multiple assistant steps | required | required | Pass (E2E + unit). One turn showed files from many steps. |
| Failed step | required | required | Pass (unit). The failed payload is derived from the real ended payload; see Phase 0. |
| Session switching | required | required | Pass (E2E + unit). Non-Git and Git sessions showed independent ledgers. |
| Reconnect | required | required | Code. A `false -> true` connection transition schedules a history refresh. |
| Non-Git | empty state | empty state | Pass (E2E + unit). `Changed files unavailable (Git snapshots required)`. |
| Snapshots disabled | empty state | empty state | Code. No files means hidden, or the configured empty state. |
| Large diff | not loaded | lazy loaded | Pass (unit). Stats only; patch is discarded; 200-row render cap. |
| Concurrent sessions | bounded | bounded | Pass (unit + code). Cache capped at 8 sessions, diff concurrency capped. |
| Binary file | path only | no line counts | Pass (unit). `binary` label, no `+X −Y`. |
| Rename | may be add + delete | API status | Code. Diff status is authoritative in C; B does not invent renames. |
| No file change | hidden / empty | hidden / empty | Pass (unit + E2E unavailable path). |
| File click -> Review | required | required | Pass (E2E). The Review pane opened on the clicked file and the card closed. |
| Keyboard / focus / Escape | required | required | Pass (unit). Pill `aria-expanded`, card focus, `Esc` close. |
| Detail timeout / 404 / abort | n/a | retry or empty | Pass (unit). 404/400 degrade to empty; timeout/network become retryable errors; abort returns idle. |
| Composer row | required | required | Pass (E2E). The changed-files row sits inside the composer capsule and follows its width. |
| Card outside click / pill click | required | required | Pass (unit + E2E). Any pointer-down outside the card closes it. |
| Opaque card and row | required | required | Pass (E2E). The row shares the composer surface; the card uses the app's deep background plus the base layer tint. |

