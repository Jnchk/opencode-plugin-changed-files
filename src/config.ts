import type { PluginConfig } from "./domain/types"

export const DEFAULT_CONFIG: PluginConfig = {
  detail: "off",
  maxTurns: 20,
  showWhenEmpty: false,
  autoLoadDetail: false,
  maxDetailRequests: 2,
  includeSubagents: false,
  debug: false,
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

/** Read plugin options defensively. Unknown or invalid values fall back to defaults. */
export function resolveConfig(options: Record<string, unknown> | undefined): PluginConfig {
  const value = options ?? {}
  const detail = value.detail === "onDemand" ? "onDemand" : "off"
  const maxTurns = typeof value.maxTurns === "number" && Number.isFinite(value.maxTurns)
    ? clamp(Math.trunc(value.maxTurns), 1, 200)
    : DEFAULT_CONFIG.maxTurns
  const maxDetailRequests = typeof value.maxDetailRequests === "number" && Number.isFinite(value.maxDetailRequests)
    ? clamp(Math.trunc(value.maxDetailRequests), 1, 4)
    : DEFAULT_CONFIG.maxDetailRequests

  return {
    detail,
    maxTurns,
    showWhenEmpty: value.showWhenEmpty === true,
    autoLoadDetail: detail === "onDemand" && value.autoLoadDetail === true,
    maxDetailRequests,
    includeSubagents: value.includeSubagents === true,
    debug: value.debug === true,
  }
}

export function isWindows(): boolean {
  if (typeof navigator === "undefined") return false
  return /windows/i.test(navigator.userAgent) || /win/i.test(navigator.platform ?? "")
}

export type { PluginConfig }
