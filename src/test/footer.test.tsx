import { createSignal } from "solid-js"
import { describe, expect, it, vi } from "vitest"
import { fireEvent, render } from "@solidjs/testing-library"
import type { FileChange, TurnRecord } from "../domain/types"
import { en } from "../i18n/en"
import { FooterView } from "../ui/footer"
import type { FooterViewProps } from "../ui/view"

const t = (key: string, params: Record<string, string | number> = {}) => {
  const template = en[key as keyof typeof en] ?? key
  return template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(params[name] ?? ""))
}
const plural = (key: string, count: number) => t(`${key}.${count === 1 ? "one" : "other"}`, { count })

const file = (path: string, extra: Partial<FileChange> = {}): FileChange => ({
  path,
  kind: "modify",
  source: "history",
  ...extra,
})

function turn(key: string, files: FileChange[], detail: TurnRecord["detail"] = { status: "idle" }): TurnRecord {
  return {
    key,
    userMessageID: key,
    startedAt: 1,
    status: "complete",
    files,
    detail,
  }
}

function props(overrides: Partial<FooterViewProps> = {}): FooterViewProps {
  const turns = [turn("u1", [file("src/a.ts"), file("src/b.ts")])]
  return {
    turns,
    selected: turns[0],
    selectedIndex: 0,
    files: turns[0]!.files,
    expanded: false,
    detailMode: "off",
    unavailable: false,
    loading: false,
    showWhenEmpty: false,
    sideOpen: false,
    t,
    plural,
    onToggle: vi.fn(),
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    onRetry: vi.fn(),
    onReview: vi.fn(),
    onFile: vi.fn(),
    ...overrides,
  }
}

describe("FooterView (B)", () => {
  it("shows the summary and file names without stats", () => {
    const { container } = render(() => <FooterView {...props()} />)
    expect(container.textContent).toContain("2 files this turn")
    expect(container.textContent).toContain("src/a.ts")
    expect(container.textContent).toContain("src/b.ts")
    expect(container.textContent).not.toContain("+12")
  })

  it("opens the panel and lists files", () => {
    render(() => {
      const [expanded, setExpanded] = createSignal(false)
      return <FooterView {...props()} expanded={expanded()} onToggle={() => setExpanded((value) => !value)} />
    })
    const button = document.querySelector('[aria-label="Show changed files"]') as HTMLButtonElement
    fireEvent.click(button)
    expect(document.body.textContent).toContain("Changed files")
    expect(document.body.textContent).toContain("Turn 1 of 1")
  })

  it("closes the card when clicking outside it", () => {
    render(() => {
      const [expanded, setExpanded] = createSignal(false)
      return <FooterView {...props()} expanded={expanded()} onToggle={() => setExpanded((value) => !value)} />
    })
    fireEvent.click(document.querySelector('[aria-label="Show changed files"]')!)
    expect(document.querySelector(".ocf-card")).not.toBeNull()
    fireEvent.pointerDown(document.body)
    expect(document.querySelector(".ocf-card")).toBeNull()
  })

  it("closes the card when clicking the pill again", () => {
    render(() => {
      const [expanded, setExpanded] = createSignal(false)
      return <FooterView {...props()} expanded={expanded()} onToggle={() => setExpanded((value) => !value)} />
    })
    fireEvent.click(document.querySelector('[aria-label="Show changed files"]')!)
    expect(document.querySelector(".ocf-card")).not.toBeNull()
    const pill = document.querySelector('[aria-label="Hide changed files"]') as HTMLButtonElement
    fireEvent.pointerDown(pill)
    fireEvent.click(pill)
    expect(document.querySelector(".ocf-card")).toBeNull()
  })

  it("calls onFile and closes the card when a row is clicked", () => {
    const onFile = vi.fn()
    const onToggle = vi.fn()
    render(() => <FooterView {...props({ expanded: true, onFile, onToggle })} />)
    const row = document.querySelector('.ocf-row[title="src/a.ts"]') as HTMLButtonElement
    fireEvent.click(row)
    expect(onFile).toHaveBeenCalledWith("src/a.ts")
    expect(onToggle).toHaveBeenCalled()
  })

  it("calls onReview", () => {
    const onReview = vi.fn()
    const { container } = render(() => <FooterView {...props({ onReview })} />)
    const review = Array.from(container.querySelectorAll("button")).find((button) => button.textContent === "Review")
    fireEvent.click(review!)
    expect(onReview).toHaveBeenCalled()
  })
})

describe("FooterView (C)", () => {
  it("renders stats and kinds in onDemand mode", () => {
    const ready: TurnRecord["detail"] = {
      status: "ready",
      files: [
        file("src/a.ts", { additions: 12, deletions: 3, kind: "modify", source: "diff" }),
        file("src/b.ts", { additions: 2, deletions: 0, kind: "add", source: "diff" }),
      ],
    }
    const turns = [turn("u1", [file("src/a.ts"), file("src/b.ts")], ready)]
    const { container } = render(() => (
      <FooterView
        {...props({
          turns,
          selected: turns[0],
          files: (ready as { files: FileChange[] }).files,
          detailMode: "onDemand",
          expanded: true,
        })}
      />
    ))
    expect(document.body.textContent).toContain("+12 −3")
    expect(document.body.textContent).toContain("+2 −0")
    expect(document.body.textContent).toContain("modified")
  })

  it("shows a retry action on error", () => {
    const onRetry = vi.fn()
    const failed = turn("u1", [file("src/a.ts")], { status: "error", message: "boom", retryable: true })
    render(() => (
      <FooterView {...props({ selected: failed, expanded: true, onRetry })} />
    ))
    expect(document.body.textContent).toContain("Could not load changes")
    const retry = Array.from(document.querySelectorAll("button")).find((button) => button.textContent === "Retry")
    fireEvent.click(retry!)
    expect(onRetry).toHaveBeenCalled()
  })
})

describe("FooterView states", () => {
  it("shows the unavailable state", () => {
    const { container } = render(() => (
      <FooterView {...props({ turns: [], selected: undefined, files: [], unavailable: true, showWhenEmpty: true })} />
    ))
    expect(container.textContent).toContain("Changed files unavailable (Git snapshots required)")
  })

  it("shows the unavailable state when expanded", () => {
    const empty = turn("u1", [])
    render(() => (
      <FooterView
        {...props({ turns: [empty], selected: empty, files: [], unavailable: true, showWhenEmpty: true, expanded: true })}
      />
    ))
    expect(document.body.textContent).toContain("Changed files unavailable (Git snapshots required)")
  })

  it("shows the empty state", () => {
    const empty = turn("u1", [])
    const { container } = render(() => (
      <FooterView {...props({ turns: [empty], selected: empty, files: [], showWhenEmpty: true })} />
    ))
    expect(container.textContent).toContain("No file changes in this turn")
  })

  it("shows the skeleton while loading", () => {
    const loading = turn("u1", [])
    render(() => (
      <FooterView {...props({ turns: [loading], selected: loading, files: [], loading: true, expanded: true })} />
    ))
    expect(document.querySelectorAll(".ocf-skeleton").length).toBe(3)
  })

  it("limits the rendered rows and reports the remainder", () => {
    const many = Array.from({ length: 205 }, (_, index) => file(`src/${index}.ts`))
    const big = turn("u1", many)
    render(() => (
      <FooterView {...props({ turns: [big], selected: big, files: many, expanded: true })} />
    ))
    expect(document.body.textContent).toContain("and 5 more")
  })

  it("closes on Escape", () => {
    const onToggle = vi.fn()
    render(() => <FooterView {...props({ expanded: true, onToggle })} />)
    fireEvent.keyDown(document, { key: "Escape" })
    expect(onToggle).toHaveBeenCalled()
  })

  it("moves between turns", () => {
    const first = turn("u1", [file("a.ts")])
    const second = turn("u2", [file("b.ts")])
    const onNext = vi.fn()
    render(() => (
      <FooterView
        {...props({ turns: [first, second], selected: first, selectedIndex: 0, files: first.files, expanded: true, onNext })}
      />
    ))
    const next = document.querySelector('[aria-label="Next turn"]') as HTMLButtonElement
    fireEvent.click(next)
    expect(onNext).toHaveBeenCalled()
  })
})

