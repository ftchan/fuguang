import { invoke } from "@tauri-apps/api/core"

export type AccessStatus = "locked" | "enabled" | "disabled"

export async function accessStatus(): Promise<AccessStatus> {
  const state = await invoke<AccessStatus>("access_status")
  if (state !== "enabled" && state !== "disabled" && state !== "locked")
    throw new Error("无法确认访问密码状态")
  return state
}

export const unlock = (password: string) => invoke<void>("unlock_app", { password })
export const changeAccess = (current: string, next: string | null) =>
  invoke<void>("change_access", { current, next })

// Native storage binds a credential to its protocol and endpoint. Restoring a
// note backup with a different URL must never forward the current user's key.
export const aiCredentials = {
  get: (endpoint: string) => invoke<string>("ai_credential", { endpoint }),
  set: (endpoint: string, value: string) => invoke<string>("ai_credential", { endpoint, value }),
}
