import { getSystemInfo, openWindow } from "@dootask/tools"

import { pluginFetch } from "./dootask"

export interface QuotaBucket {
  kind: string
  remaining_ratio: number
  next_reset_at?: string | null
}

export interface AccountOverview {
  instance_id: string
  plan: { code: string; name: string }
  buckets: QuotaBucket[]
  store: { bound: boolean; email: string; username: string }
  credit: { balance: number; priority: "subscription_first" | "wallet_first" }
}

export interface LoginAccount {
  id: number
  instance_id: string
  subscription_code: string
  subscription_name: string
}

export interface GatewayResult<T> {
  ok: boolean
  data: T | null
  /** 网关给的原因，取不到为空串 */
  message: string
  /** 令牌已经失效 */
  invalidToken: boolean
}

// 网关令牌放 X-Gateway-Token：Authorization 留给应用令牌（插件后端据此校验管理员）
export const gateway = async <T,>(
  path: string,
  options: { method?: "GET" | "POST"; token?: string; body?: object } = {},
): Promise<GatewayResult<T>> => {
  const headers: Record<string, string> = {}
  if (options.token) headers["X-Gateway-Token"] = options.token
  if (options.body) headers["Content-Type"] = "application/json"
  try {
    const response = await pluginFetch(`/ai/gateway${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body && JSON.stringify(options.body),
    })
    const json = await response.json().catch(() => null)
    // 商店接口是 {code, message, data}，/v1 是 {error: {message, type}}
    const reason = json?.message ?? json?.error?.message
    return {
      ok: response.ok && json?.code === 200,
      data: json?.data ?? null,
      message: typeof reason === "string" ? reason.trim() : "",
      invalidToken: json?.error?.type === "invalid_request_error",
    }
  } catch {
    return { ok: false, data: null, message: "", invalidToken: false }
  }
}

/** 在固定文案后面带上网关给的原因 */
export const withReason = (text: string, message: string) => (message ? `${text}: ${message}` : text)

// 容器里只有内网地址，站点地址只能由前端提供
export const siteOrigin = async (): Promise<string> => {
  try {
    const { baseUrl } = await getSystemInfo()
    return baseUrl ? new URL(baseUrl).origin : ""
  } catch {
    return ""
  }
}

export const gatewayBaseUrl = async (): Promise<string> => {
  const { ok, data } = await gateway<{ base_url?: string }>("/config")
  return (ok && data?.base_url) || ""
}

export const provision = async () => {
  const baseUrl = await gatewayBaseUrl()
  const result = await gateway<{ gateway_token?: string }>("/provision", {
    method: "POST",
    body: { site_origin: await siteOrigin() },
  })
  const token = result.ok ? (result.data?.gateway_token ?? "") : ""
  return { token, baseUrl, message: result.message }
}

/** 链接只能打开一次、15 分钟有效：点了才取，取到马上打开 */
export const openCheckout = async (token: string) => {
  const result = await gateway<{ url: string }>("/checkout-link", { method: "POST", token })
  if (!result.ok || !result.data?.url) throw new Error(result.message)
  await openWindow(result.data.url)
}

export const LOW_QUOTA = 0.2

export const tightestBucket = (overview: AccountOverview | null) =>
  overview?.buckets.reduce<QuotaBucket | null>(
    (lowest, bucket) => (!lowest || bucket.remaining_ratio < lowest.remaining_ratio ? bucket : lowest),
    null,
  ) ?? null
