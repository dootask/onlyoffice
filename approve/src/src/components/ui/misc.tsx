import { AlertCircle, History } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { useBackLayer } from '#/lib/back-intercept'
import { cn } from '#/lib/utils'
import { useT } from '#/lib/i18n/context'
import type { MsgKey } from '#/lib/i18n/messages'
import { Alert, AlertDescription } from '#/components/ui/alert'
import { Badge } from '#/components/ui/badge'
import { Skeleton } from '#/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '#/components/ui/breadcrumb'

// 子页面包屑里「来源」（顶层路由）的显示名 key。
const CRUMB_LABEL: Partial<Record<string, MsgKey>> = {
  '/': 'ui.crumb.start',
  '/todo': 'ui.crumb.todo',
  '/done': 'ui.crumb.done',
  '/cc': 'ui.crumb.cc',
  '/mine': 'ui.crumb.mine',
  '/stats': 'ui.crumb.stats',
  '/admin': 'ui.crumb.admin',
  '/admin/backup': 'ui.crumb.backup',
  '/admin/insts': 'adminInst.title',
}

/**
 * 三级子页（详情 / 发起 / 模板编辑）统一标题行：来源列表（可点返回）> 当前页，宽屏右侧放页面主操作，手机操作留在页面底部。
 * 返回（返回键、侧滑、电脑上按 Esc）回到来源列表，不收起应用。
 */
export function SubPageBreadcrumb({
  parent,
  current,
  actions,
}: {
  parent?: string
  current: ReactNode
  actions?: ReactNode
}) {
  const t = useT()
  const navigate = useNavigate()
  const to = parent && CRUMB_LABEL[parent] ? parent : '/'
  useBackLayer(true, () => void navigate({ to }), { escape: false })
  return (
    <div className="page-head gap-3">
      <Breadcrumb className="min-w-0 flex-1">
        <BreadcrumbList className="flex-nowrap">
          <BreadcrumbItem className="shrink-0">
            <BreadcrumbLink asChild>
              <Link to={to}>{t(CRUMB_LABEL[to] ?? 'nav.start')}</Link>
            </BreadcrumbLink>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem className="min-w-0">
            <BreadcrumbPage className="block truncate">
              {current}
            </BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      {actions ? (
        <div className="flex shrink-0 items-center gap-2 max-md:hidden">
          {actions}
        </div>
      ) : null}
    </div>
  )
}

// ───────────────────────── 骨架屏 ─────────────────────────
// 各页按自己的实际排版画骨架：标题、页签、表头等不依赖数据的部分直接画真的，
// 只有数据位置用色块，尺寸和真实内容一致，数据回来时页面不跳。
// 色块前 300ms 不显示（animate-bone），数据很快回来时直接出内容；表格用固定列宽，内容回来列不变宽窄。

/** 一块骨架色块 */
export function Bone({ className }: { className?: string }) {
  return <Skeleton className={className} />
}

/** 加载中的容器：读屏只读一次「加载中」 */
export function Loading({
  className,
  children,
}: {
  className?: string
  children?: ReactNode
}) {
  const t = useT()
  return (
    <div
      className={className}
      aria-busy="true"
      aria-label={t('common.loading')}
    >
      {children ?? (
        <div className="space-y-2">
          <Bone className="h-10 w-full rounded-lg" />
          <Bone className="h-10 w-full rounded-lg" />
          <Bone className="h-10 w-full rounded-lg" />
        </div>
      )}
    </div>
  )
}

export interface SkeletonColumn {
  /** 表头文字（真表头，和加载完一致） */
  label?: ReactNode
  /** 表头、单元格的类名（如窄屏隐藏、右对齐） */
  className?: string
  /** 单元格里色块的类名（宽高） */
  bone?: string
}

/** 表格骨架：用真的表格和表头，行高、列宽（className 传和真表格一样的 table-fixed 与列宽）和加载完一致 */
export function TableSkeleton({
  columns,
  rows = 8,
  className,
}: {
  columns: Array<SkeletonColumn>
  rows?: number
  className?: string
}) {
  return (
    <Loading>
      <Table className={className}>
        <TableHeader>
          <TableRow>
            {columns.map((c, i) => (
              <TableHead key={i} className={c.className}>
                {c.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {Array.from({ length: rows }, (_, r) => (
            <TableRow key={r} className="hover:bg-transparent">
              {columns.map((c, i) => (
                <TableCell key={i} className={c.className}>
                  <Bone className={cn('h-4 w-20', c.bone)} />
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Loading>
  )
}

/** 表单骨架：标题 14 + 间距 6 + 控件 32，字段间距 16，和 FormRenderer 一致 */
export function FormSkeleton({
  fields = 4,
  className,
}: {
  fields?: number
  className?: string
}) {
  return (
    <div className={cn('space-y-4', className)}>
      {Array.from({ length: fields }, (_, i) => (
        <div key={i} className="space-y-1.5">
          <Bone className="h-3.5 w-16" />
          <Bone className="h-8 w-full pointer-coarse:h-10" />
        </div>
      ))}
    </div>
  )
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-2xl bg-block py-12 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      {hint ? (
        <p className="mt-1 text-xs text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  )
}

/** 填回草稿后的提示：一行小字 + 清空 */
export function DraftNotice({ onClear }: { onClear: () => void }) {
  const t = useT()
  return (
    <p role="status" className="flex items-center gap-1.5 text-xs text-text-3">
      <History className="size-3.5 shrink-0" />
      {t('ui.draft.restored')}
      <span aria-hidden>·</span>
      <button
        type="button"
        onClick={onClear}
        className="rounded text-primary-text outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        {t('ui.draft.clear')}
      </button>
    </p>
  )
}

export function ErrorBar({ message }: { message: string }) {
  return (
    <Alert variant="destructive" className="mb-4">
      <AlertCircle />
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  )
}

// ───────────────────────── 状态标签 ─────────────────────────

const STATUS_META: Partial<Record<string, { labelKey: MsgKey; cls: string }>> =
  {
    voided: { labelKey: 'adminInst.voided', cls: 'bg-fill text-text-2' },
    draft: { labelKey: 'ui.status.draft', cls: 'bg-fill text-text-2' },
    running: {
      labelKey: 'ui.status.running',
      cls: 'bg-info-soft text-info-text',
    },
    approved: {
      labelKey: 'ui.status.approved',
      cls: 'bg-primary-soft text-primary-text',
    },
    rejected: {
      labelKey: 'ui.status.rejected',
      cls: 'bg-danger-soft text-danger-text',
    },
    withdrawn: {
      labelKey: 'ui.status.withdrawn',
      cls: 'bg-fill text-text-2',
    },
    archived: {
      labelKey: 'ui.status.archived',
      cls: 'bg-warning-soft text-warning-text',
    },
  }

export function StatusBadge({ status }: { status: string }) {
  const t = useT()
  const meta = STATUS_META[status]
  return (
    <Badge
      className={cn(
        'rounded-full border-transparent',
        meta?.cls ?? 'bg-fill text-text-2',
      )}
    >
      {meta ? t(meta.labelKey) : status}
    </Badge>
  )
}

/** 把 ISO/SQLite 时间字符串格式化为本地可读时间。 */
export function formatTime(s: string | null | undefined): string {
  if (!s) return '—'
  // SQLite datetime('now') 是 UTC 的 'YYYY-MM-DD HH:MM:SS'，补 Z 让 Date 按 UTC 解析。
  const iso = s.includes('T') ? s : s.replace(' ', 'T') + 'Z'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return s
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
