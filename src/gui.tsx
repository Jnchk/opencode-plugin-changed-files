import { Plugin, Slot } from "@opencode/plugin/gui"
import { definition } from "./definition"
import { ChangedFilesFooter } from "./ui/footer"

export default Plugin.define({
  ...definition,
  setup(ctx) {
    ctx.add(Slot, {
      at: "window.bottom",
      render: () => <ChangedFilesFooter />,
    })
  },
})
