import { createFileRoute } from '@tanstack/react-router'
import { notFound } from '#/lib/auth'
import { serveDownloadLink } from '#/lib/download-link'
import { serverT } from '#/lib/i18n/server'

// GET /apps/approve/api/downloads/:id → 短时下载链接（见 lib/download-link）。
// 不校验身份：链接由已鉴权的导出、备份接口签发，随机且 60 秒过期。
export const Route = createFileRoute('/api/downloads/$id')({
  server: {
    handlers: {
      GET: ({ request, params }: { request: Request; params: { id: string } }) =>
        serveDownloadLink(params.id) ??
        notFound(serverT(request)('server.err.fileNotFound')),
    },
  },
})
