import { useEffect, useState } from "react"

// Fast local reads should not flash a loading message between tabs.
export function DelayedStatus({ className, children }: { className: string; children: string }) {
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 250)
    return () => clearTimeout(timer)
  }, [])
  return <div className={className} aria-busy="true" role="status">{visible ? children : null}</div>
}
