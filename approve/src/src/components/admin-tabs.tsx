import { Link, useRouterState } from '@tanstack/react-router'
import { cn } from '#/lib/utils'
import { segmentClass, segmentListClass } from '#/components/ui/controls'
import { useT } from '#/lib/i18n/context'
import type { MsgKey } from '#/lib/i18n/messages'

// 「管理」三页签：移动端在内容顶部以分段控件切换（同「我审批的」）；桌面端由左侧边栏切换，故隐藏。
const ADMIN_TABS: Array<{ path: string; labelKey: MsgKey }> = [
  { path: '/admin/insts', labelKey: 'adminInst.title' },
  { path: '/stats', labelKey: 'nav.stats' },
  { path: '/admin', labelKey: 'nav.templates' },
  { path: '/admin/backup', labelKey: 'nav.backup' },
]

function normalize(pathname: string): string {
  const p = pathname.replace(/^\/apps\/approve/, '')
  return p === '' ? '/' : p
}

export function AdminTabs() {
  const t = useT()
  const raw = useRouterState({ select: (s) => s.location.pathname })
  const pathname = normalize(raw)
  return (
    <div className={cn(segmentListClass, 'mb-4 w-full md:hidden')}>
      {ADMIN_TABS.map((tab) => (
        <Link
          key={tab.path}
          to={tab.path}
          className={cn(segmentClass(pathname === tab.path), 'flex-1 px-2')}
        >
          {t(tab.labelKey)}
        </Link>
      ))}
    </div>
  )
}
