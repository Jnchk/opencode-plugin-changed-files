# Phase 0 — Contract validation

This document records the OpenCode 2.4.3 contracts the plugin relies on. All shapes were verified against
`@opencode/plugin@2.4.3` / `@opencode/client@2.4.3` type declarations and against a live OpenCode Desktop 2.4.3
server (`opencode-cli 2.4.3-x64`) running on this machine.

Fixtures live in `src/test/fixtures/`:

| File | Source |
| --- | --- |
| `session-step-ended.json` | captured from the live `/api/event` SSE stream (session `ses_dd3505dafffenblUCyWsKLikR8`) |
| `session-step-failed.json` | derived from the real ended payload: same session/assistant ids and files, `type` changed to `session.step.failed`, `error` from `SessionStructuredError`. No real step-level failure could be induced; see the note below. |
| `messages.json` | `GET /api/session/{sessionID}/message?order=asc` for the same session |
| `session-diff.json` | `GET /api/session/{sessionID}/diff?from={messageID}` for the same session |
| `fixture-meta.json` | session id, user message id, capture time |

## Environment

- Desktop app: `OpenCode.exe` 2.4.3 (`C:\Users\jck_0\AppData\Local\Programs\ai.opencode.desktop`)
- Sidecar server: `opencode-cli.exe` 2.4.3-x64
- Plugin SDK: `@opencode/plugin@2.4.3`
- Session store: SQLite `~/.local/share/opencode/opencode.db`

## GUI plugin contract

Imports come from `@opencode/plugin/gui`:

- `Plugin.define({ setup })` is the default export of the `./gui-experimental` bundle.
- `ctx.add(Slot, { at: "window.bottom", render })` renders the footer. The slot input is `Record<string, never>`;
  the component reads the routed session with `ctx.sessions.current()`.
- `ctx.sessions.current()` returns a `MountedSession` (`SessionRef` plus `directory`, `project`, `visit`, ...).
- `ctx.options` holds the `options` object from the plugin entry in `opencode.json(c)`.
- `ctx.use(Changes)` follows the built-in review contract exported from `@opencode/plugin/gui/review`;
  `Changes.focus(session, path)` and `Changes.open(session)` open the built-in Review pane.
- The plugin id is the package name because this package has no server part: `opencode-plugin-changed-files`.

## Session data contract

`session.server.data` is `@opencode/client/solid`'s `Data`:

```ts
data.on("session.step.ended", (event) => {})
data.on("session.step.failed", (event) => {})
data.session.message.list(session.id): SessionMessageInfo[]
data.session.message.get(session.id, messageID): SessionMessageInfo | undefined
```

### `SessionMessageAssistant.snapshot`

```ts
snapshot?: {
  start?: string // snapshot id
  end?: string   // snapshot id
  files?: string[] // session-relative paths
}
```

`snapshot.files` only exists when the project is a Git worktree, snapshots are enabled, and the step changed files in
the session's active directory. It is an array of paths, not `FileDiffInfo`.

### `session.step.ended` / `session.step.failed`

```ts
{
  type: "session.step.ended"
  data: {
    sessionID: string
    assistantMessageID: string
    finish: "stop" | "length" | "tool-calls" | "content-filter" | "error" | "unknown"
    snapshot?: string
    files?: string[] // session-relative paths
  }
}
```

`session.step.failed` has the same `sessionID`, `assistantMessageID`, `snapshot?` and `files?`, plus `error`.
The live payload does **not** include the file status (`added` / `modified` / `deleted`) nor line stats.

## Session diff contract

The SDK exposes the API directly:

```ts
const files = await session.server.client.session.diff({
  sessionID: session.id,
  from: turn.userMessageID,
})
// Promise<FileDiffInfo[]>
```

Wire format: `GET /api/session/{sessionID}/diff?from={userMessageID}` returns `{ "data": FileDiffInfo[] }`.
The promise SDK unwraps the envelope. `from` is a user message id; `to` is optional.

```ts
interface FileDiffInfo {
  file: string           // session-relative path
  patch: string          // unified diff; intentionally not cached by this plugin
  additions: number
  deletions: number
  status: "added" | "deleted" | "modified"
  more?: true            // the server truncated the patch
}
```

The client must pass the session's location when it is not the server's default location. `RequestOptions.headers`
accepts `x-opencode-directory`; the desktop app encodes it as `encodeURIComponent(directory)`. This plugin reads
`session.server.client` and passes that header for each diff request, so a session in a worktree resolves correctly.

Failure modes to degrade to an empty detail state:

- non-Git project / snapshots disabled: `{ "data": [] }`
- unknown session / bad `from`: 404 `SessionNotFoundError` or `MessageNotFoundError`
- server unreachable / timeout: rejected call or aborted `AbortSignal`
- binary file: returned with `additions`/`deletions` possibly `0`; the plugin shows no line counts when both are 0
  and the patch has no hunks

## Event ordering

Events arrive over SSE and can race the initial history read. `LiveSource` buffers events until `HistorySource.load`
finishes, then replays them. Duplicate `session.step.ended` events for the same `assistantMessageID` merge by path, so
they do not duplicate rows.

## Failure fixture note

The live server emits `session.execution.failed` before any step starts when the selected model is unavailable
(verified with `openai/gpt-4o-mini`), so it does not produce a `session.step.failed` payload. A step-level provider
error in the middle of a stream could not be induced safely. `session-step-failed.json` is therefore the real
`session.step.ended` payload with the type changed and an error object from `SessionStructuredError`; the field set is
the generated SDK type. Both events reach the same handler in `SessionEventLiveSource`, and the unit suite covers the
failed branch.

## Captured values (session `ses_dd3505dafffenblUCyWsKLikR8`)

- `session.step.ended.data.files = [".phase0-fixture-2.txt"]`
- `session.step.ended.data.snapshot = "010bd6b95d8f7bfd007d7ab03d8a12e668361ec1"`
- `assistant.snapshot = { start, end, files: [".phase0-fixture-2.txt"] }`
- `session diff` returns one `added` file with `additions: 1`, `deletions: 0`
- The session directory is a Git worktree; the project was re-detected by `POST /api/location/reload` after `git init`.
  Without a Git project, snapshots stay empty.

## Verified field notes

- The persisted assistant message may omit `snapshot` while the Git project has no changes, or while snapshots are
  disabled. `groupTurns` must treat it as optional.
- `event.data.files` is optional; the plugin never synthesizes files.
- `event.data.assistantMessageID` is the assistant message id, not the user turn id.
- A turn can contain several assistant messages (one per step); all their `snapshot.files` merge into one turn.
- `session.step.failed` is not fatal to the footer: its files still merge and the turn is marked failed.
