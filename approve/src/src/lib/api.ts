// 前端 API 封装：统一前缀 /apps/approve/api。
// 在 DooTask 里时带上应用令牌（Authorization: Bearer），服务端用它向主程序反查当前用户
// （见 lib/auth.ts requireUser）；直接用浏览器打开时不带，鉴权接口会返回 401。
import type { Attachment } from '#/lib/types'
import { DEFAULT_LOCALE } from '#/lib/i18n/locale'
import type { Locale } from '#/lib/i18n/locale'
import { translate } from '#/lib/i18n/translate'

const API_BASE = '/apps/approve/api'

// 当前界面语言：由 LocaleProvider 解析出宿主 ?lang= 后写入，供 api() 以 x-lang 头透传，
// 让服务端产出的文案（接口错误、机器人推送卡片）按触发请求的用户语言渲染。
let _locale: Locale = DEFAULT_LOCALE

export function setLocale(locale: Locale) {
  _locale = locale
}

export function getLocale(): Locale {
  return _locale
}

/** 每次请求时向 DooTask 取应用令牌（SDK 负责缓存和续期）；不在 DooTask 里返回 null。 */
async function appToken(): Promise<string | null> {
  try {
    const tools = await import('@dootask/tools')
    return await tools.getAppToken()
  } catch {
    return null
  }
}

async function authHeaders(): Promise<Record<string, string>> {
  const h: Record<string, string> = { 'x-lang': _locale }
  const token = await appToken()
  if (token) h.authorization = `Bearer ${token}`
  return h
}

export class ApiError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** 发起请求，自动解析 { data } / { error }。GET 用 api(path)；写操作传 method+json。 */
export async function api<T = unknown>(
  path: string,
  init?: RequestInit & { json?: unknown },
): Promise<T> {
  let body = init?.body
  const extra: Record<string, string> = {}
  if (init?.json !== undefined) {
    extra['content-type'] = 'application/json'
    body = JSON.stringify(init.json)
  }
  const headers: Record<string, string> = {
    ...(await authHeaders()),
    ...extra,
    ...(init?.headers as Record<string, string> | undefined),
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, body })
  let payload: unknown = null
  try {
    payload = await res.json()
  } catch {
    /* 无 body */
  }
  if (!res.ok) {
    const msg =
      (payload as { error?: string } | null)?.error ||
      translate(_locale, 'common.requestFailed', { status: res.status })
    throw new ApiError(msg, res.status)
  }
  return (payload as { data?: T } | null)?.data as T
}

/**
 * 鉴权下载：path 接口校验身份后返回 60 秒有效的下载链接（服务端 lib/download-link），
 * 在 DooTask 里交给它下载（各端原生下载），直接用浏览器打开时用临时 <a> 下载。
 */
export async function downloadFile(path: string): Promise<void> {
  const { url } = await api<{ url: string }>(path)
  const absolute = new URL(url, window.location.href).href
  try {
    const tools = await import('@dootask/tools')
    if (await tools.isHosted()) {
      await tools.download(absolute)
      return
    }
  } catch {
    /* 取不到 SDK 时落到下方浏览器下载 */
  }
  const a = document.createElement('a')
  a.href = absolute
  a.download = ''
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/**
 * 上传单个文件到插件本地存储（经 POST /api/uploads），返回 { name, url, size, mime }。
 * FormData 不手动设 content-type（api 会让浏览器自带 multipart boundary）。
 */
export async function uploadFile(file: File): Promise<Attachment> {
  const { maxUploadBytes } = await api<{ maxUploadBytes: number }>('/uploads')
  if (file.size > maxUploadBytes) {
    throw new ApiError(
      translate(_locale, 'server.err.fileTooLarge', {
        name: file.name,
        max: maxUploadBytes / 1024 / 1024,
      }),
      413,
    )
  }
  const fd = new FormData()
  fd.append('file', file)
  return api<Attachment>('/uploads', { method: 'POST', body: fd })
}
