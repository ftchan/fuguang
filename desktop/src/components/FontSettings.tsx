import { useEffect, useState } from "react"
import { fontPlans, fontLicenses, fontNotice, fontDisclaimer } from "@yumo/design-tokens/fontPlans.ts"

export function FontSettings() {
  const [selected, select] = useState(document.documentElement.dataset.fontPlan)
  const [error, setError] = useState(false)
  useEffect(() => {
    const refresh = () => select(document.documentElement.dataset.fontPlan)
    window.addEventListener("storage", refresh)
    return () => window.removeEventListener("storage", refresh)
  }, [])
  return <div className="font-settings">
    <div role="radiogroup" aria-label="字体">
      {fontPlans.map(plan => <label key={plan.id} style={{fontFamily: 'var(--plan-' + plan.id + ')'}}>
        <input type="radio" name="font-plan" checked={selected === plan.id} onChange={() => {
          try {
            localStorage.setItem("yumo-font-plan", plan.id)
            document.documentElement.dataset.fontPlan = plan.id
            select(plan.id)
            setError(false)
          } catch { setError(true) }
        }} />
        <span>{plan.label}<small>{plan.description}</small></span>
        <span className="font-sample">浮光笔记 Aa 123</span>
      </label>)}
    </div>
    {error && <p role="alert">无法保存字体设置，请检查本地存储空间。</p>}
    <div className="font-notice">
      <strong>{fontNotice}</strong>
      <p>两套方案的代码字体均为 JetBrains Mono。{fontDisclaimer}</p>
      <details><summary>查看字体许可协议与免责声明</summary>
        {Object.entries(fontLicenses).map(([name, license]) => <details key={name}>
          <summary>{name}</summary><div className="font-license">{license}</div>
        </details>)}
      </details>
    </div>
  </div>
}
