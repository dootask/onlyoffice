import { verifyUserToken } from '#/lib/dootask-server'
import { serverT } from '#/lib/i18n/server'
import type { AuthUser } from '#/lib/types'

function adminIds(): Array<number> {
  return (process.env.APPROVE_ADMIN_USER_IDS || '')
    .split(',')
    .map((s) => parseInt(s.trim(), 10))
    .filter((n) => Number.isFinite(n))
}

/**
 * 取请求里的应用令牌（`Authorization: Bearer <token>`）。
 * 来源：插件页面经 SDK getAppToken() 取得后带上；`doo app call` / AI 调用由应用商店
 * 为当前用户签发后转发。令牌都会经主程序反查确认身份。
 */
export function getRequestToken(request: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('authorization') ?? '')
  return m ? m[1] : null
}

// 反查结果缓存：同一 token 在短时间内复用，避免每个请求都打主程序。
const TOKEN_TTL_MS = 60_000
const tokenCache = new Map<
  string,
  {
    user: {
      userid: number
      nickname: string
      email?: string
      identity?: Array<string>
    }
    at: number
  }
>()

/**
 * 服务端鉴权辅助（比 crm 多一步加固）。
 *
 * 用请求里的应用令牌构造 DooTaskClient 调主程序 users/info **反查真实身份**，
 * 再据此判定管理员。
 *
 * @returns 成功 → AuthUser；失败 → 一个 401 Response（调用方直接 return 即可）。
 *
 * 用法：
 *   const auth = await requireUser(request)
 *   if (auth instanceof Response) return auth
 *   // 此后 auth 为可信的 AuthUser
 */
export async function requireUser(
  request: Request,
): Promise<AuthUser | Response> {
  const t = serverT(request)
  const token = getRequestToken(request)
  if (!token) return unauthorized(t('server.err.missingCred'))

  let basic = readCache(token)
  if (!basic) {
    const verified = await verifyUserToken(token)
    if (!verified) return unauthorized(t('server.err.invalidCred'))
    basic = verified
    sweepCache()
    tokenCache.set(token, { user: verified, at: Date.now() })
  }

  const admins = adminIds()
  // 配置了管理员名单时仅名单内为管理员；留空时自动回退为 DooTask 系统管理员。
  const isAdmin =
    admins.length > 0
      ? admins.includes(basic.userid)
      : Array.isArray(basic.identity) && basic.identity.includes('admin')
  return {
    userId: basic.userid,
    nickname: basic.nickname,
    email: basic.email,
    isAdmin,
  }
}

// 应用令牌会定期换新，旧条目过期后顺手清掉，避免缓存一直增长。
function sweepCache() {
  const now = Date.now()
  for (const [key, hit] of tokenCache) {
    if (now - hit.at > TOKEN_TTL_MS) tokenCache.delete(key)
  }
}

function readCache(token: string) {
  const hit = tokenCache.get(token)
  if (!hit) return null
  if (Date.now() - hit.at > TOKEN_TTL_MS) {
    tokenCache.delete(token)
    return null
  }
  return hit.user
}

// ---- 响应助手 ----
export const ok = (data: unknown, init?: ResponseInit) =>
  Response.json({ data }, init)
export const created = (data: unknown) =>
  Response.json({ data }, { status: 201 })
export const badRequest = (error: string) =>
  Response.json({ error }, { status: 400 })
export const unauthorized = (error = 'unauthorized') =>
  Response.json({ error }, { status: 401 })
export const forbidden = (error = 'forbidden') =>
  Response.json({ error }, { status: 403 })
export const notFound = (error = 'not found') =>
  Response.json({ error }, { status: 404 })

/** 安全解析 JSON body，失败返回 null。 */
export async function readJson<T = Record<string, unknown>>(
  request: Request,
): Promise<T | null> {
  try {
    return (await request.json()) as T
  } catch {
    return null
  }
}
