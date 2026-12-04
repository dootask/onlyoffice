import { useEffect, useRef, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { ListFilter, Search, Trash2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { confirmAction } from '#/lib/dootask'
import { cn } from '#/lib/utils'
import { pillClass } from '#/components/ui/controls'
import { useT } from '#/lib/i18n/context'
import type { MsgKey } from '#/lib/i18n/messages'
import { useActivate } from '#/components/keep-alive'
import { useUsers } from '#/lib/use-users'
import { UserChip } from '#/components/ui/user-chip'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '#/components/ui/table'
import { ListPager } from '#/components/ui/list-pager'
import {
  EmptyState,
  ErrorBar,
  TableSkeleton,
  StatusBadge,
  formatTime,
} from '#/components/ui/misc'
import {
  CardList,
  CardListSkeleton,
  CardMenu,
  CardMetaRow,
  CardTitleRow,
  ListCard,
} from '#/components/ui/list-card'
import type { DefSummary, InstSummary } from '#/lib/types'

export type Box = 'todo' | 'done' | 'mine' | 'cc' | 'admin'

const TITLE_KEY: Record<Box, MsgKey> = {
  admin: 'adminInst.title',
  todo: 'inst.title.todo',
  done: 'inst.title.done',
  mine: 'inst.title.mine',
  cc: 'inst.title.cc',
}
const EMPTY_HINT_KEY: Record<Box, MsgKey> = {
  admin: 'adminInst.emptyHint',
  todo: 'inst.emptyHint.todo',
  done: 'inst.emptyHint.done',
  mine: 'inst.emptyHint.mine',
  cc: 'inst.emptyHint.cc',
}

const STATUS_ALL = '__all__'
const STATUS_OPTIONS: Array<{ value: string; labelKey: MsgKey }> = [
  { value: 'running', labelKey: 'inst.status.running' },
  { value: 'approved', labelKey: 'inst.status.approved' },
  { value: 'rejected', labelKey: 'inst.status.rejected' },
  { value: 'withdrawn', labelKey: 'inst.status.withdrawn' },
  { value: 'archived', labelKey: 'inst.status.archived' },
  { value: 'voided', labelKey: 'adminInst.voided' },
]

// 模板名映射跨视图共享一次拉取即可（列表项只回 def_id）。
let defNameCache: Record<number, string> | null = null

interface ListResp {
  items: Array<InstSummary>
  total: number
}

/**
 * 宽屏表格固定列宽：骨架和真表格一样宽，数据回来列不变；标题列占剩下的。
 * 窄屏（< 768）换成卡片，表格最小宽度只在宽屏窄窗口时起作用，再窄就横向滚动
 */
const TABLE_CLASS = 'table-fixed min-w-[736px]'
const COL_CLASS = {
  template: 'w-40',
  status: 'w-24',
  initiator: 'w-40',
  submittedAt: 'w-40',
  actions: 'w-20 text-right',
}

const isDeletableStatus = (status: string) =>
  status === 'voided' || status === 'withdrawn' || status === 'rejected'

export function InstListView({ box, active }: { box: Box; active: boolean }) {
  const t = useT()
  const navigate = useNavigate()
  const [items, setItems] = useState<Array<InstSummary>>([])
  const [total, setTotal] = useState(0)
  const [defNames, setDefNames] = useState<Record<number, string>>(
    defNameCache ?? {},
  )
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [keyword, setKeyword] = useState('')
  const [debKeyword, setDebKeyword] = useState('')
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const loadedOnce = useRef(false)

  // 搜索词防抖。
  useEffect(() => {
    const timer = setTimeout(() => setDebKeyword(keyword), 300)
    return () => clearTimeout(timer)
  }, [keyword])
  // 过滤条件变化回到第一页。
  useEffect(() => setPage(1), [debKeyword, status, pageSize])

  async function load() {
    setError(null)
    try {
      const qs = new URLSearchParams({
        box,
        page: String(page),
        pageSize: String(pageSize),
      })
      if (debKeyword) qs.set('keyword', debKeyword)
      if (status) qs.set('status', status)
      const res = await api<ListResp>(
        `${box === 'admin' ? '/admin/insts' : '/insts'}?${qs.toString()}`,
      )
      setItems(res.items)
      setTotal(res.total)
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('inst.loadFailed'))
    } finally {
      setLoading(false)
    }
  }

  // 拉取模板名（一次性，跨视图缓存）。
  useEffect(() => {
    if (defNameCache) return
    api<Array<DefSummary>>('/defs')
      .then((defs) => {
        const map: Record<number, string> = {}
        for (const d of defs) map[d.id] = d.name
        defNameCache = map
        setDefNames(map)
      })
      .catch(() => {
        /* 模板名解析失败时退化为「模板#id」 */
      })
  }, [])

  // 激活时按当前分页/过滤加载；切回本视图后台刷新。
  useEffect(() => {
    if (!active) return
    loadedOnce.current = true
    load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, page, pageSize, debKeyword, status])
  useActivate(active, () => {
    if (loadedOnce.current) load()
  })

  const userOf = useUsers(items.map((r) => r.initiator_id))

  const open = (id: number) =>
    navigate({
      to: '/insts/$id',
      params: { id: String(id) },
      search: { from: box === 'admin' ? '/admin/insts' : `/${box}` },
    })

  const removeInst = async (r: InstSummary) => {
    if (
      !(await confirmAction(
        t('adminInst.deleteConfirm', { title: r.title }),
        t('adminInst.delete'),
      ))
    )
      return
    try {
      await api(`/admin/insts/${r.id}`, { method: 'DELETE' })
      load()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('inst.loadFailed'))
    }
  }

  return (
    <div>
      {/* 桌面端标题独占一行（移动端顶部标题栏已显示），让右上角留给胶囊 */}
      <h1 className="page-head mb-4 text-lg font-semibold max-md:hidden">
        {t(TITLE_KEY[box])}
      </h1>

      {/* 搜索 + 筛选（移动端用筛选图标弹出状态，桌面端保留下拉） */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative flex-1 sm:w-64 sm:flex-none">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('inst.searchPlaceholder')}
              className="pl-8"
            />
          </div>
          {/* 移动端状态筛选 */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label={t('inst.filterByStatus')}
                className={cn(
                  'relative shrink-0 sm:hidden',
                  status && 'text-primary-text',
                )}
              >
                <ListFilter className="size-4" />
                {status ? (
                  <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
                ) : null}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={status || STATUS_ALL}
                onValueChange={(v) => setStatus(v === STATUS_ALL ? '' : v)}
              >
                <DropdownMenuRadioItem value={STATUS_ALL}>
                  {t('inst.allStatus')}
                </DropdownMenuRadioItem>
                {STATUS_OPTIONS.map((o) => (
                  <DropdownMenuRadioItem key={o.value} value={o.value}>
                    {t(o.labelKey)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {/* 桌面端状态筛选：胶囊按钮 */}
        <div className="flex flex-wrap gap-2 max-sm:hidden">
          {[
            { value: '', labelKey: 'inst.allStatus' as MsgKey },
            ...STATUS_OPTIONS,
          ].map((o) => (
            <button
              key={o.value}
              type="button"
              onClick={() => setStatus(o.value)}
              className={pillClass(status === o.value)}
            >
              {t(o.labelKey)}
            </button>
          ))}
        </div>
      </div>

      {error ? <ErrorBar message={error} /> : null}

      {loading ? (
        <>
          <div className="max-md:hidden">
            <TableSkeleton
              className={TABLE_CLASS}
              columns={[
                { label: t('inst.col.title'), bone: 'w-28' },
                {
                  label: t('inst.col.template'),
                  className: COL_CLASS.template,
                  bone: 'w-16',
                },
                {
                  label: t('inst.col.status'),
                  className: COL_CLASS.status,
                  bone: 'h-[22px] w-14 rounded-full',
                },
                {
                  label: t('inst.col.initiator'),
                  className: COL_CLASS.initiator,
                  bone: 'h-6 w-20 rounded-full',
                },
                  {
                    label: t('inst.col.submittedAt'),
                    className: COL_CLASS.submittedAt,
                    bone: 'h-3 w-28',
                  },
                  ...(box === 'admin'
                    ? [{ className: COL_CLASS.actions, bone: 'ml-auto h-7 w-12' }]
                    : []),
                ]}
            />
          </div>
          <CardListSkeleton />
        </>
      ) : items.length === 0 ? (
        <EmptyState title={t('inst.empty')} hint={t(EMPTY_HINT_KEY[box])} />
      ) : (
        <>
          <div className="max-md:hidden">
            <Table className={TABLE_CLASS}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('inst.col.title')}</TableHead>
                  <TableHead className={COL_CLASS.template}>
                    {t('inst.col.template')}
                  </TableHead>
                  <TableHead className={COL_CLASS.status}>
                    {t('inst.col.status')}
                  </TableHead>
                  <TableHead className={COL_CLASS.initiator}>
                    {t('inst.col.initiator')}
                  </TableHead>
                  <TableHead className={COL_CLASS.submittedAt}>
                    {t('inst.col.submittedAt')}
                  </TableHead>
                  {box === 'admin' ? (
                    <TableHead className={COL_CLASS.actions} />
                  ) : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((r) => (
                  <TableRow
                    key={r.id}
                    className="cursor-pointer"
                    onClick={() => open(r.id)}
                  >
                    <TableCell className="truncate font-medium">
                      {r.title}
                    </TableCell>
                    <TableCell className="truncate text-muted-foreground">
                      {defNames[r.def_id] ??
                        t('inst.templateFallback', { id: r.def_id })}
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={r.status} />
                    </TableCell>
                    <TableCell>
                      <UserChip user={userOf(r.initiator_id)} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatTime(r.created_at)}
                    </TableCell>
                    {box === 'admin' ? (
                      <TableCell
                        className="text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {isDeletableStatus(r.status) ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-destructive hover:text-destructive"
                            onClick={() => removeInst(r)}
                          >
                            <Trash2 className="size-3.5" />
                            {t('common.delete')}
                          </Button>
                        ) : null}
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <CardList>
            {items.map((r) => (
              <ListCard key={r.id} onOpen={() => open(r.id)}>
                <CardTitleRow>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {r.title}
                  </span>
                  <StatusBadge status={r.status} />
                  {box === 'admin' && isDeletableStatus(r.status) ? (
                    <CardMenu>
                      <DropdownMenuItem
                        variant="destructive"
                        onSelect={() => removeInst(r)}
                      >
                        {t('common.delete')}
                      </DropdownMenuItem>
                    </CardMenu>
                  ) : null}
                </CardTitleRow>
                <CardMetaRow>
                  {/* 已提交的发起人都是自己，不显示 */}
                  {box === 'mine' ? null : (
                    <UserChip
                      user={userOf(r.initiator_id)}
                      className="min-w-0 max-w-[40%] text-text-2"
                    />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    {defNames[r.def_id] ??
                      t('inst.templateFallback', { id: r.def_id })}
                  </span>
                  <span className="shrink-0">{formatTime(r.created_at)}</span>
                </CardMetaRow>
              </ListCard>
            ))}
          </CardList>
          <ListPager
            total={total}
            page={page}
            pageSize={pageSize}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}
    </div>
  )
}
