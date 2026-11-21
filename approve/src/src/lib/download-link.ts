/**
 * 短时下载链接（仅服务端）。
 *
 * 导出、备份这类鉴权下载交给 DooTask 的 download() 执行，它只拿到一个地址、带不了请求头；
 * 应用令牌又不能放进地址。所以接口先校验身份，把文件登记在这里换一个随机地址，
 * 前端拿地址交给 DooTask 下载。地址 60 秒内有效，进程内存保存（单进程服务）。
 */
import { randomUUID } from 'node:crypto'

const TTL_MS = 60_000
const URL_PREFIX = '/apps/approve/api/downloads/'

interface Entry {
  body: Uint8Array<ArrayBuffer>
  name: string
  contentType: string
  expiresAt: number
}

const entries = new Map<string, Entry>()

function sweep(now: number) {
  for (const [id, entry] of entries) {
    if (entry.expiresAt <= now) entries.delete(id)
  }
}

/** 登记一个待下载的文件，返回相对地址。 */
export function createDownloadLink(file: {
  body: Uint8Array<ArrayBuffer>
  name: string
  contentType: string
}): string {
  const now = Date.now()
  sweep(now)
  const id = randomUUID()
  entries.set(id, { ...file, expiresAt: now + TTL_MS })
  return URL_PREFIX + id
}

/** GET /api/downloads/:id：过期或不存在返回 null。 */
export function serveDownloadLink(id: string): Response | null {
  const now = Date.now()
  sweep(now)
  const entry = entries.get(id)
  if (!entry) return null
  const ascii = entry.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')
  return new Response(entry.body, {
    headers: {
      'content-type': entry.contentType,
      'content-length': String(entry.body.length),
      'content-disposition': `attachment; filename="${ascii || 'download'}"; filename*=UTF-8''${encodeURIComponent(entry.name)}`,
      'cache-control': 'no-store',
    },
  })
}
