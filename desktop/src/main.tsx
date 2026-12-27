import React from "react"
import ReactDOM from "react-dom/client"
import App from "./App"
import {HeroTheme} from "./components/HeroTheme"
import "@yumo/design-tokens/fonts.css"
import "./index.css"
import "./theme-dark.css"
import "./desktop.css"
import "./palette-yuque.css"
import "@yumo/design-tokens/theme.css"
import "./production.css"
import "./workspace-ui.css"
import "./shadcn-workspace.css"
import "./hero-workspace.css"
import "./memo-stream.css"
import "./memo-design.css"
import "./profile-design.css"
import "./home-design.css"
import "./library-design.css"
import "./interaction-design.css"

document.documentElement.dataset.palette = "yuque"
const applyFont = () => {
  document.documentElement.dataset.fontPlan = localStorage.getItem("yumo-font-plan") === "source" ? "source" : "harmony"
}
applyFont()
window.addEventListener("storage", event => {
  if (event.key === "yumo-font-plan" || event.key === null) applyFont()
})
document.title = "浮光笔记"

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <HeroTheme><App /></HeroTheme>
  </React.StrictMode>,
)

import "./hero-design.css"
import "./settings-design.css"
import "./interaction-states.css"
import "./editor-design.css"
import "./editor-blocks.css"
import "./dialog-design.css"
import "./ai-design.css"
import "./workspace-tabs.css"
import "./workbench-theme.css"

import 'katex/dist/katex.min.css'
import '@yumo/editor-core/richBlocks.css'
import "./pc-workspace.css"
