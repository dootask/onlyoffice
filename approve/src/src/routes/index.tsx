import { createFileRoute, redirect } from '@tanstack/react-router'
import { StartLauncher } from '#/components/views/start-launcher'

// 「发起申请」：分类模板宫格（落地页）。
// 消息里的审批卡片以 ?detail=<实例 ID>&from=<列表> 打开审批中心：直接换到详情页，返回回到 from 列表。
export const Route = createFileRoute('/')({
  validateSearch: (
    s: Record<string, unknown>,
  ): { detail?: number; from?: string } => ({
    detail: Number(s.detail) > 0 ? Number(s.detail) : undefined,
    from: typeof s.from === 'string' ? s.from : undefined,
  }),
  beforeLoad: ({ search, location }) => {
    if (!search.detail) return
    // 地址上其余参数（theme、lang 等，服务端渲染和首屏主题要用）原样带过去
    const { detail: _detail, ...rest } = location.search as Record<
      string,
      unknown
    >
    throw redirect({
      to: '/insts/$id',
      params: { id: String(search.detail) },
      search: rest as { from?: string },
      replace: true,
    })
  },
  component: StartLauncher,
})
