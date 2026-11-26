import { createFileRoute } from '@tanstack/react-router'
import { useT } from '#/lib/i18n/context'
import { InstDetailView } from '#/components/detail/inst-detail'

// 详情窗口入口（config.yml 菜单 key=details）：旧消息里的审批卡片以 ?id= 打开；新卡片改开审批中心（见 routes/index.tsx）。
export const Route = createFileRoute('/details')({
  validateSearch: (s: Record<string, unknown>): { id?: number } => ({
    id: Number(s.id) || undefined,
  }),
  component: DetailsPage,
})

function DetailsPage() {
  const t = useT()
  const { id } = Route.useSearch()
  if (!id || id <= 0) {
    return <p className="text-sm text-destructive">{t('detail.invalidId')}</p>
  }
  return <InstDetailView instId={id} />
}
