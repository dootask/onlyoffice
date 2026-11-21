import { getAppToken, isHosted } from "@dootask/tools"

// @dootask/tools（2.x）适配：设置页以 iframe 窗口运行在 DooTask 里，直接用浏览器打开时
// isHosted() 为 false，请求不带应用令牌，插件后端会返回 401/403。

let hostedPromise: Promise<boolean> | null = null

/** 是否运行在 DooTask 里（结果缓存，只握手一次） */
export const hosted = (): Promise<boolean> => {
  hostedPromise ??= isHosted().catch(() => false)
  return hostedPromise
}

/** 请求插件自己的后端（/ai/...）：带上应用令牌（Authorization: Bearer），后端据此验明管理员身份 */
export const pluginFetch = async (path: string, init: RequestInit = {}): Promise<Response> => {
  const headers = new Headers(init.headers)
  if (await hosted()) {
    headers.set("Authorization", `Bearer ${await getAppToken()}`)
  }
  return fetch(path, { ...init, headers })
}
