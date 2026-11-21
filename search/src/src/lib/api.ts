/**
 * 前端 API 客户端：在 DooTask 里每次请求带上应用令牌（Authorization: Bearer），
 * 服务端逐请求向主程序验明管理员身份。令牌由 SDK 缓存和续期，这里不保存。
 */

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const BASE = '/apps/search/api'

async function appToken(): Promise<string | null> {
  try {
    const tools = await import('@dootask/tools')
    return await tools.getAppToken()
  } catch {
    return null
  }
}

export async function api<T>(
  path: string,
  init?: RequestInit & { json?: unknown },
): Promise<T> {
  const token = await appToken()
  const headers: Record<string, string> = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(init?.json !== undefined ? { 'Content-Type': 'application/json' } : {}),
  }
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { ...headers, ...(init?.headers as Record<string, string>) },
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  })
  const body = (await res.json().catch(() => ({}))) as { data?: T; error?: string }
  if (!res.ok) throw new ApiError(res.status, body.error || `HTTP ${res.status}`)
  return body.data as T
}
