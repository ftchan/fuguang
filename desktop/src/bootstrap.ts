import { listen } from "@tauri-apps/api/event"
import { getCurrentWindow } from "@tauri-apps/api/window"
import { invoke, isTauri } from "@tauri-apps/api/core"
const report = (error: unknown) => {
  const root = document.getElementById("root")
  if (root && !root.childElementCount) {
    const message = document.createElement("p")
    message.style.cssText =
      "padding:48px;font:16px/1.8 sans-serif;white-space:pre-wrap"
    message.textContent = `无法启动浮光笔记。请重新打开应用。\n${String(error)}`
    root.append(message)
    if (isTauri()) {
      const exit = () => void invoke("finish_exit")
      void listen("yumo-exit-requested", exit)
      void getCurrentWindow().onCloseRequested(exit)
    }
  }
}
window.addEventListener("error", (event) =>
  report(event.error || event.message),
)
window.addEventListener("unhandledrejection", (event) => report(event.reason))
void import("./main").catch(report)
