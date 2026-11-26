import { useEffect, useLayoutEffect, useState } from 'react'
import type { ComponentType } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import {
  BarChart3,
  CheckCircle2,
  Clock,
  ClipboardList,
  DatabaseBackup,
  FilePlus2,
  Forward,
  SendHorizontal,
  SlidersHorizontal,
} from 'lucide-react'
import type { LucideProps } from 'lucide-react'
import { cn } from '#/lib/utils'
import { useDooTask } from '#/lib/dootask'
import { connectBackLayers } from '#/lib/back-intercept'
import { connectHostLayout } from '#/lib/host-layout'
import { api } from '#/lib/api'
import { useT } from '#/lib/i18n/context'
import type { MsgKey } from '#/lib/i18n/messages'

type Icon = ComponentType<LucideProps>

interface NavItem {
  to: string
  labelKey: MsgKey
  icon: Icon
  exact?: boolean
  adminOnly?: boolean
  /** 移动端底部 Tab 高亮命中的额外路径（如「我审批的」覆盖待处理/已处理/抄送）。 */
  match?: Array<string>
}

interface NavGroup {
  labelKey?: MsgKey
  items: Array<NavItem>
}

// 桌面端左侧导航（按组）。
const SIDEBAR_GROUPS: Array<NavGroup> = [
  { items: [{ to: '/', labelKey: 'nav.start', icon: FilePlus2, exact: true }] },
  {
    labelKey: 'nav.group.received',
    items: [
      { to: '/todo', labelKey: 'nav.todo', icon: Clock },
      { to: '/done', labelKey: 'nav.done', icon: CheckCircle2 },
      { to: '/cc', labelKey: 'nav.cc', icon: Forward },
    ],
  },
  {
    labelKey: 'nav.group.submitted',
    items: [{ to: '/mine', labelKey: 'nav.mine', icon: SendHorizontal }],
  },
  {
    labelKey: 'nav.group.manage',
    items: [
      {
        to: '/admin/insts',
        labelKey: 'adminInst.title',
        icon: ClipboardList,
        adminOnly: true,
      },
      { to: '/stats', labelKey: 'nav.stats', icon: BarChart3, adminOnly: true },
      {
        to: '/admin',
        labelKey: 'nav.templates',
        icon: SlidersHorizontal,
        adminOnly: true,
        exact: true,
      },
      {
        to: '/admin/backup',
        labelKey: 'nav.backup',
        icon: DatabaseBackup,
        adminOnly: true,
      },
    ],
  },
]

// 移动端底部 Tab。
const BOTTOM_TABS: Array<NavItem> = [
  { to: '/', labelKey: 'nav.start', icon: FilePlus2, exact: true },
  {
    to: '/todo',
    labelKey: 'nav.tab.myApprovals',
    icon: CheckCircle2,
    match: ['/todo', '/done', '/cc'],
  },
  { to: '/mine', labelKey: 'nav.mine', icon: SendHorizontal },
  {
    to: '/admin',
    labelKey: 'nav.tab.manage',
    icon: SlidersHorizontal,
    adminOnly: true,
    // 移动端「管理」合并数据统计 / 模板管理 / 数据备份，内部用分段控件切换（见 AdminTabs）。
    match: ['/admin', '/admin/insts', '/admin/backup', '/stats'],
  },
]

// 顶层路由（侧边栏/底部 Tab 可直达）：在这些页点返回 = 退出微应用回 DooTask；
// 其余子页（详情 / 发起 / 模板编辑）点返回 = 应用内后退。
const ROOT_PATHS = [
  '/',
  '/todo',
  '/done',
  '/cc',
  '/mine',
  '/stats',
  '/admin',
  '/admin/insts',
]

function normalize(pathname: string): string {
  const p = pathname.replace(/^\/apps\/approve/, '')
  return p === '' ? '/' : p
}

// 子页（发起表单 / 详情 / 模板编辑）归属到哪个顶层导航高亮：
// - /start/*    → 发起申请（/）
// - /admin/defs/* → 审批管理（/admin）
// - /insts/*    → 来源列表（from，仅当为已知顶层路径），否则不高亮
function effectivePath(pathname: string, from?: string): string {
  if (pathname.startsWith('/start/')) return '/'
  if (pathname.startsWith('/admin/defs/')) return '/admin'
  if (pathname.startsWith('/insts/'))
    return from && ROOT_PATHS.includes(from) ? from : pathname
  return pathname
}

// 顶层路由的移动端标题栏文案。桌面端各页自身 h1 显示标题、移动端 h1 隐藏（max-md:hidden），
// 统一由顶部标题栏据当前路径显示，避免移动端各页都只显示「审批中心」。
const PAGE_TITLE: Record<string, MsgKey> = {
  '/': 'nav.start',
  '/todo': 'nav.todo',
  '/done': 'nav.done',
  '/cc': 'nav.cc',
  '/mine': 'nav.mine',
  '/stats': 'nav.stats',
  '/admin': 'nav.templates',
  '/admin/backup': 'nav.backup',
  '/admin/insts': 'adminInst.title',
}

function titleKeyOf(pathname: string): MsgKey {
  if (pathname.startsWith('/insts/')) return 'page.title.detail'
  if (pathname.startsWith('/start/')) return 'nav.start'
  if (pathname.startsWith('/admin/defs/')) return 'page.title.templateEdit'
  return PAGE_TITLE[pathname] ?? 'app.title'
}

const ADMIN_CACHE_KEY = 'approve:isAdmin'

/** 是否管理员：先用上次的结果画出管理菜单和底部「管理」页签，接口回来再更正，避免菜单晚到把页签挤动 */
function useIsAdmin(ready: boolean): boolean {
  const [isAdmin, setIsAdmin] = useState(false)
  useLayoutEffect(() => {
    try {
      setIsAdmin(localStorage.getItem(ADMIN_CACHE_KEY) === '1')
    } catch {
      /* 存储不可用时等接口 */
    }
  }, [])
  useEffect(() => {
    if (!ready) return
    const save = (value: boolean) => {
      setIsAdmin(value)
      try {
        localStorage.setItem(ADMIN_CACHE_KEY, value ? '1' : '0')
      } catch {
        /* 忽略 */
      }
    }
    api<{ isAdmin?: boolean }>('/me')
      .then((me) => save(!!me.isAdmin))
      .catch(() => setIsAdmin(false))
  }, [ready])
  return isAdmin
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const t = useT()
  const { status } = useDooTask()
  const isAdmin = useIsAdmin(status === 'ready')
  const raw = useRouterState({ select: (s) => s.location.pathname })
  const pathname = normalize(raw)
  const search = useRouterState({ select: (s) => s.location.search })
  const from = typeof search.from === 'string' ? search.from : undefined
  // 子页高亮归属的顶层路径（侧边栏 / 底部 Tab 据此判定激活）。
  const eff = effectivePath(pathname, from)

  // 胶囊位置、安全区跟随 DooTask（写成 CSS 变量，见 lib/host-layout）。
  useEffect(() => {
    if (status !== 'ready') return
    let cancelled = false
    let dispose: (() => void) | undefined
    import('@dootask/tools')
      .then(async (tools) => {
        const off = await connectHostLayout(tools)
        if (cancelled) off()
        else dispose = off
      })
      .catch(() => {
        /* 取不到 SDK 时走样式默认值 */
      })
    return () => {
      cancelled = true
      dispose?.()
    }
  }, [status])

  // 原生返回：应用内有打开的浮层（抽屉等）时手机返回先关浮层，没有时收起应用（见 lib/back-intercept）。
  useEffect(() => {
    if (status !== 'ready') return
    let cancelled = false
    let dispose: (() => void) | undefined
    import('@dootask/tools')
      .then((tools) => {
        const off = connectBackLayers(tools)
        if (cancelled) off()
        else dispose = off
      })
      .catch(() => {
        /* 取不到 SDK 时忽略 */
      })
    return () => {
      cancelled = true
      dispose?.()
    }
  }, [status])

  // 各列表数量（侧边栏角标）。随握手就绪与路由变化刷新，保持大致实时。
  const [counts, setCounts] = useState<Record<string, number>>({})
  useEffect(() => {
    if (status !== 'ready') return
    let cancelled = false
    api<{ todo: number; done: number; cc: number; mine: number }>('/counts')
      .then((c) => {
        if (!cancelled)
          setCounts({
            '/todo': c.todo,
            '/done': c.done,
            '/cc': c.cc,
            '/mine': c.mine,
          })
      })
      .catch(() => {
        /* 角标拉取失败忽略 */
      })
    return () => {
      cancelled = true
    }
  }, [status, pathname])

  return (
    <div className="flex min-h-screen">
      {/* 桌面端左侧边栏：不铺底、不加分割线，标题和胶囊同一条中线 */}
      <aside className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col md:flex">
        {/* 子页面时跟着子页面标题行一起变矮（见 lib/host-layout） */}
        <div className="mt-[var(--capsule-top)] flex h-[var(--capsule-height)] shrink-0 items-center px-6">
          <span className="text-base font-semibold">{t('app.title')}</span>
        </div>
        <nav className="flex-1 space-y-5 overflow-y-auto px-3 pt-5 pb-[calc(1rem+var(--safe-area-bottom))]">
          {SIDEBAR_GROUPS.map((group, gi) => {
            const items = group.items.filter((it) => !it.adminOnly || isAdmin)
            if (items.length === 0) return null
            return (
              <div key={gi} className="space-y-0.5">
                {group.labelKey ? (
                  <p className="px-3 pb-1 text-xs text-text-3">
                    {t(group.labelKey)}
                  </p>
                ) : null}
                {items.map((it) => {
                  const active = it.exact
                    ? eff === it.to
                    : eff.startsWith(it.to)
                  return (
                    <Link
                      key={it.to}
                      to={it.to}
                      className={cn(
                        'flex h-9 items-center gap-2.5 rounded-lg px-3 text-sm transition-colors',
                        active
                          ? 'bg-fill font-medium text-foreground'
                          : 'text-text-2 hover:bg-fill-hover hover:text-foreground',
                      )}
                    >
                      <it.icon
                        className={cn(
                          'size-4 shrink-0',
                          active && 'text-primary-text',
                        )}
                      />
                      <span className="flex-1 truncate">{t(it.labelKey)}</span>
                      {counts[it.to] ? (
                        <span className="text-xs text-text-3 tabular-nums">
                          {counts[it.to]}
                        </span>
                      ) : null}
                    </Link>
                  )
                })}
              </div>
            )
          })}
        </nav>
      </aside>

      {/* 主内容区 */}
      <main className="min-w-0 flex-1 pb-[calc(3.5rem+var(--safe-area-bottom))] md:pb-[var(--safe-area-bottom)]">
        {/* 移动端顶部标题栏：和胶囊同一条中线，右侧让出胶囊（返回交由各子页自身的返回控件 / 胶囊）；
            下边距等于胶囊离安全区顶的距离，胶囊上下留空一致 */}
        <div className="sticky top-0 z-30 bg-canvas pt-[var(--capsule-top)] pr-[var(--capsule-inset)] pb-[calc(var(--capsule-top)_-_var(--safe-area-top))] pl-[var(--capsule-right)] md:hidden">
          <div className="flex h-[var(--capsule-height)] items-center">
            <span className="truncate text-base font-semibold">
              {t(titleKeyOf(pathname))}
            </span>
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-[var(--capsule-right)] pt-4 pb-6 md:pt-0 md:pr-[var(--capsule-right)] md:pl-4">
          {children}
        </div>
      </main>

      {/* 移动端底部 Tab：色块底，不加分割线 */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex bg-block pb-[var(--safe-area-bottom)] md:hidden">
        {BOTTOM_TABS.filter((tab) => !tab.adminOnly || isAdmin).map((tab) => {
          const active = tab.match
            ? tab.match.includes(eff)
            : tab.exact
              ? eff === tab.to
              : eff.startsWith(tab.to)
          return (
            <Link
              key={tab.to}
              to={tab.to}
              className={cn(
                'flex h-14 flex-1 flex-col items-center justify-center gap-0.5 text-[11px] transition-colors',
                active ? 'font-medium text-primary-text' : 'text-text-3',
              )}
            >
              <tab.icon className="size-5" />
              {t(tab.labelKey)}
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
