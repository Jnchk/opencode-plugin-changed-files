# opencode-plugin-changed-files

A Desktop-only OpenCode GUI plugin that renders a per-turn **Changed files** footer in `window.bottom`.

It consumes the native snapshot data OpenCode already records (`assistant.snapshot.files` and live
`session.step.ended` / `session.step.failed` events) and keeps its own per-turn ledger. It does not patch OpenCode and
does not work around the native footer bug in the core client.

## Requirements

- OpenCode Desktop 2.4.x (experimental GUI plugin API).
- The session runs in a **Git worktree**.
- `snapshots` is enabled (the default in a Git worktree).
- Changed files are inside the session's active directory.

SVN, non-Git directories, and the Web UI are not supported. In those cases the footer shows an empty/unavailable state
or hides, and it never invents data.

## Install

Build the GUI bundle once:

```sh
npm install
npm run build
```

Then add the absolute plugin directory to your global `~/.config/opencode/opencode.jsonc`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/absolute/path/to/opencode-plugin-changed-files",
      "options": {
        "detail": "off",
      },
    },
  ],
}
```

The plugin is a local package with a `./gui-experimental` export. The Desktop app resolves that export from the
package, so rebuilding `dist/gui-experimental.cjs` reloads the GUI. Restart the app if the plugin was not listed before.

After a published release:

```jsonc
{
  "plugins": [
    {
      "package": "opencode-plugin-changed-files",
      "options": { "detail": "onDemand" },
    },
  ],
}
```

## Options

| Option | Default | Values | Meaning |
| --- | --- | --- | --- |
| `detail` | `"off"` | `"off"`, `"onDemand"` | `off` is Phase B: file names only. `onDemand` is Phase C: load diff stats for the selected turn and card rows. |
| `maxTurns` | `20` | `1..200` | Turns kept by the footer. |
| `showWhenEmpty` | `false` | boolean | Show a compact empty/unavailable bar instead of hiding. |
| `autoLoadDetail` | `false` | boolean | With `detail: "onDemand"`, preload the newest turns. Defaults off to avoid N+1 requests. |
| `maxDetailRequests` | `2` | `1..4` | Concurrent diff requests. |
| `includeSubagents` | `false` | boolean | Reserved for a future attribution policy. Child sessions are not merged today. |
| `debug` | `false` | boolean | Log paths and states only. Never logs file contents, patches, or prompts. |

## Behavior

### Phase B (`detail: "off"`)

- Loads `data.session.message.list(session.id)` and groups messages into user turns.
- Merges every assistant step's `snapshot.files` into its turn.
- Subscribes to `session.step.ended` and `session.step.failed` for real-time updates.
- Buffers live events until history is loaded, then replays them.
- De-duplicates by normalized session-relative path and keeps the most specific known kind.
- Shows file names only; no line stats and no session diff calls.

### Phase C (`detail: "onDemand"`)

- Adds `SessionDiffSource` on top of B without changing B's data path.
- Calls `session.server.client.session.diff({ sessionID, from: userMessageID })` once for the selected turn to show
  its stats on the floating pill, and lazily for other turns when the card navigates to them.
- Shows `+X −Y` and the file kind in the card and the first two files on the pill. Binary files show `binary` and no
  line counts.
- Keeps a per-turn stats cache, at most `maxDetailRequests` concurrent requests, aborts on session switch, and turns
  timeouts and failures into a retry action.
- Never keeps the returned patch in memory.

## UI

- The changed-files row sits **inside the composer capsule**, directly under the composer's action row, sharing its
  background, border, and rounded bottom corners. It inherits the app's interface font.
- The row shows the file count, the first two files with stats (in C mode), and a **Review** button. Its width follows
  the composer, so opening the side panel narrows it with the chat column. If a future app layout no longer exposes the
  composer capsule, it falls back to a floating pill below the composer.
- Clicking the row toggles a compact rounded card above the composer (max 760px wide, 286px tall, scrollable), centered
  in the chat column. Clicking the row again, clicking anywhere outside the card, or pressing `Esc` closes it.
- The card keeps previous/next turn navigation, `aria-expanded` on the pill, and keyboard-focusable rows.
- Clicking a file calls `Changes.focus(session, path)` from the built-in Review plugin and closes the card; clicking
  **Review** calls `Changes.open(session)`. If Review is unavailable, the file opens through the app's link router.
- At most 200 rows render; the rest are summarized as “and N more”.
- The footer hides when there are no changes, unless `showWhenEmpty` is on. Non-Git or unsupported VCS shows
  “Changed files unavailable (Git snapshots required)”.
- All copy comes from the plugin's `i18n` map.

## Architecture

```text
ui/                 footer, turn list, file row, empty state, styles (view model only)
state/              session cache/controller, turn selector, detail loader
domain/             TurnRecord, FileChange, groupTurns, mergeFiles
sources/            HistorySource, LiveSource, DiffSource, NoopDiffSource
```

- `Footer` never calls an API directly.
- B and C differ only in `DiffSource`.
- Event names, SDK shapes, and path normalization are isolated in adapters.
- New sources (SVN, filesystem watching) can be added without touching the UI.

## Development

```sh
npm run typecheck
npm run test
npm run build
npm run check
```

- `vite.config.ts` uses `@opencode/plugin/gui/vite`, which emits one CommonJS bundle at
  `dist/gui-experimental.cjs`.
- `vitest.config.ts` renders Solid components in jsdom.
- `src/test/fixtures/` holds the live contract captures described in `docs/phase-0-contract.md`.

## Limitations

- Desktop only. The Web UI does not load configuration GUI plugins.
- No SVN and no filesystem/hash snapshots.
- Attribution across concurrent sessions or subagents is best-effort. `includeSubagents` is reserved.
- Renames may appear as an add plus a delete in B. In C, the diff API status is authoritative.
- The GUI plugin API is experimental. This package pins `@opencode/plugin@2.4.3` and isolates the SDK behind adapters;
  a newer Desktop release may require an updated adapter and a new release.
- The footer does not replace the built-in Review pane and does not render patches.

## Privacy

- Only talks to the local OpenCode server through the provided SDK client.
- No telemetry.
- No model calls or runtime tokens.
- No file contents, patches, prompts, or diffs are logged. Debug logs contain paths and statuses only.
