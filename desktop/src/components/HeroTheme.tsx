import { ListClock } from "./ListTime"
import { Toast } from "@heroui/react"
import { installWebKitPressFallback } from "../platform/webkitPress"
import { useEffect, type ReactNode } from "react"
import { Icon } from "./Icon"

export function HeroTheme({ children }: { children: ReactNode }) {
  useEffect(() => {
    if ("PointerEvent" in window && /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent)) {
      return installWebKitPressFallback(window)
    }
  }, [])
  return <>
    <ListClock>{children}</ListClock>
    <Toast.Provider placement="top" width={320} className="app-toast-region" maxVisibleToasts={3}>
      {({ toast }) => {
        const { variant, title, description, actionProps, isLoading } = toast.content
        const name = isLoading ? "loading" : variant === "danger" ? "error"
          : variant === "warning" ? "warning" : variant === "success" ? "check" : "info"
        return <Toast placement="top" toast={toast} variant={variant}>
          <Toast.Indicator variant={variant}><Icon name={name} size={16}/></Toast.Indicator>
          <Toast.Content>
            {title && <Toast.Title>{title}</Toast.Title>}
            {description && <Toast.Description>{description}</Toast.Description>}
          </Toast.Content>
          {actionProps?.children && <Toast.ActionButton {...actionProps}/>}
          <Toast.CloseButton aria-label="关闭"><Icon name="close" size={14}/></Toast.CloseButton>
        </Toast>
      }}
    </Toast.Provider>
  </>
}

