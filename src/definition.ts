import { Plugin } from "@opencode/plugin/gui"
import { en } from "./i18n/en"

/** Declarations only; `gui.tsx` adds the window setup. */
export const definition = Plugin.define({
  i18n: { en },
})
