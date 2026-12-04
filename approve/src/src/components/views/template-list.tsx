import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { FolderKanban, ListFilter, Plus, Search } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { resolveCategoryLabel } from '#/lib/categories'
import { useCategories } from '#/lib/use-categories'
import { confirmAction, useDooTask } from '#/lib/dootask'
import { cn } from '#/lib/utils'
import { pillClass } from '#/components/ui/controls'
import { useT } from '#/lib/i18n/context'
import { Button } from '#/components/ui/button'
import { Badge } from '#/components/ui/badge'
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
import { AdminTabs } from '#/components/admin-tabs'
import { CategoryManagerDialog } from '#/components/views/category-manager-dialog'

interface DefRow {
  id: number
  name: string
  category: string
  icon: string | null
  version: number
  status: string
  sort_order: number
  updated_at: string
}

const STATUS_ALL = '__all__'

/**
 * 宽屏表格固定列宽：骨架和真表格一样宽，数据回来列不变；模板列占剩下的。
 * 表格最小宽度 = 固定列 544 + 模板列至少 160；窄屏（< 768）换成卡片
 */
const TABLE_CLASS = 'table-fixed min-w-[820px]'
const COL_CLASS = {
  category: 'w-28',
  sort: 'w-20',
  status: 'w-20',
  version: 'w-16',
  updatedAt: 'w-36',
  actions: 'w-48 text-right',
}

export function TemplateList() {
  const t = useT()
  const navigate = useNavigate()
  const { status: dtStatus } = useDooTask()
  const { categories } = useCategories()
  const [rows, setRows] = useState<Array<DefRow>>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [catOpen, setCatOpen] = useState(false)
  const [sortDrafts, setSortDrafts] = useState<Record<number, string>>({})

  const [keyword, setKeyword] = useState('')
  const [debKeyword, setDebKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  useEffect(() => {
    const timer = setTimeout(() => setDebKeyword(keyword), 300)
    return () => clearTimeout(timer)
  }, [keyword])
  useEffect(() => setPage(1), [debKeyword, statusFilter, pageSize])

  const load = () => {
    const qs = new URLSearchParams({
      all: '1',
      page: String(page),
      pageSize: String(pageSize),
    })
    if (debKeyword) qs.set('keyword', debKeyword)
    if (statusFilter) qs.set('status', statusFilter)
    api<{ items: Array<DefRow>; total: number }>(`/defs?${qs.toString()}`)
      .then((res) => {
        setRows(res.items)
        setTotal(res.total)
        setSortDrafts({})
      })
      .catch((e) =>
        setError(e instanceof ApiError ? e.message : t('tpl.loadFailed')),
      )
      .finally(() => setLoading(false))
  }
  useEffect(() => {
    if (dtStatus === 'ready') load()
    else if (dtStatus !== 'loading') setLoading(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dtStatus, page, pageSize, debKeyword, statusFilter])

  const edit = (id: number) =>
    navigate({ to: '/admin/defs/$id', params: { id: String(id) } })

  const saveSort = async (d: DefRow) => {
    if (!(d.id in sortDrafts)) return
    const raw = sortDrafts[d.id]
    const next = Number.parseInt(raw, 10)
    setSortDrafts((prev) => {
      const copy = { ...prev }
      delete copy[d.id]
      return copy
    })
    if (!Number.isFinite(next) || next === d.sort_order) return
    try {
      await api(`/defs/${d.id}`, { method: 'PUT', json: { sort_order: next } })
      load()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('tpl.sortFailed'))
    }
  }

  const toggle = async (d: DefRow) => {
    const next = d.status === 'enabled' ? 'disabled' : 'enabled'
    try {
      await api(`/defs/${d.id}`, { method: 'PUT', json: { status: next } })
      load()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('tpl.toggleFailed'))
    }
  }
  const del = async (d: DefRow) => {
    if (
      !(await confirmAction(
        t('tpl.deleteConfirm', { name: d.name }),
        t('tpl.deleteTitle'),
      ))
    )
      return
    try {
      await api(`/defs/${d.id}`, { method: 'DELETE' })
      load()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('tpl.deleteFailed'))
    }
  }

  return (
    <div>
      <AdminTabs />
      {/* 桌面端标题独占一行，让右上角留给胶囊 */}
      <h1 className="page-head mb-4 text-lg font-semibold max-md:hidden">
        {t('nav.templates')}
      </h1>

      {/* 搜索 + 筛选 + 新建（移动端用筛选图标 + 仅图标新建，桌面端保留下拉与文字按钮） */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <div className="relative flex-1 sm:w-64 sm:flex-none">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder={t('tpl.searchPlaceholder')}
              className="pl-8"
            />
          </div>
          {/* 移动端状态筛选 */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label={t('tpl.filterByStatus')}
                className={cn(
                  'relative shrink-0 sm:hidden',
                  statusFilter && 'text-primary-text',
                )}
              >
                <ListFilter className="size-4" />
                {statusFilter ? (
                  <span className="absolute top-1 right-1 size-1.5 rounded-full bg-primary" />
                ) : null}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={statusFilter || STATUS_ALL}
                onValueChange={(v) =>
                  setStatusFilter(v === STATUS_ALL ? '' : v)
                }
              >
                <DropdownMenuRadioItem value={STATUS_ALL}>
                  {t('common.all')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="enabled">
                  {t('tpl.statusEnabled')}
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="disabled">
                  {t('tpl.statusDisabled')}
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          {/* 移动端分类管理 & 新建（仅图标） */}
          <Button
            variant="outline"
            size="icon"
            aria-label={t('tpl.manageCategories')}
            className="shrink-0 sm:hidden"
            onClick={() => setCatOpen(true)}
          >
            <FolderKanban className="size-4" />
          </Button>
          <Button
            size="icon"
            aria-label={t('tpl.create')}
            className="shrink-0 sm:hidden"
            onClick={() =>
              navigate({ to: '/admin/defs/$id', params: { id: 'new' } })
            }
          >
            <Plus className="size-4" />
          </Button>
        </div>
        {/* 桌面端状态筛选：胶囊按钮 */}
        <div className="flex gap-2 max-sm:hidden">
          {(
            [
              ['', 'common.all'],
              ['enabled', 'tpl.statusEnabled'],
              ['disabled', 'tpl.statusDisabled'],
            ] as const
          ).map(([value, labelKey]) => (
            <button
              key={value}
              type="button"
              onClick={() => setStatusFilter(value)}
              className={pillClass(statusFilter === value)}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
        {/* 桌面端管理分类 & 新建 */}
        <div className="ml-auto flex items-center gap-2 max-sm:hidden">
          <Button variant="outline" onClick={() => setCatOpen(true)}>
            <FolderKanban className="size-4" /> {t('tpl.manageCategories')}
          </Button>
          <Button
            onClick={() =>
              navigate({ to: '/admin/defs/$id', params: { id: 'new' } })
            }
          >
            <Plus className="size-4" /> {t('tpl.create')}
          </Button>
        </div>
      </div>

      <CategoryManagerDialog
        open={catOpen}
        onOpenChange={setCatOpen}
        onSaved={load}
      />

      {error ? <ErrorBar message={error} /> : null}

      {loading ? (
        <>
          <div className="max-md:hidden">
            <TableSkeleton
              className={TABLE_CLASS}
              columns={[
                { label: t('tpl.col.template'), bone: 'w-32' },
                {
                  label: t('tpl.col.category'),
                  className: COL_CLASS.category,
                  bone: 'h-3 w-16',
                },
                {
                  label: t('tpl.col.sort'),
                  className: COL_CLASS.sort,
                  bone: 'h-6 w-12',
                },
                {
                  label: t('tpl.col.status'),
                  className: COL_CLASS.status,
                  bone: 'h-[22px] w-12 rounded-full',
                },
                {
                  label: t('tpl.col.version'),
                  className: COL_CLASS.version,
                  bone: 'h-3 w-6',
                },
                {
                  label: t('tpl.col.updatedAt'),
                  className: COL_CLASS.updatedAt,
                  bone: 'h-3 w-28',
                },
                { className: COL_CLASS.actions, bone: 'ml-auto h-7 w-36' },
              ]}
            />
          </div>
          <CardListSkeleton />
        </>
      ) : rows.length === 0 ? (
        <EmptyState title={t('tpl.empty')} hint={t('tpl.emptyHint')} />
      ) : (
        <>
          <div className="max-md:hidden">
            <Table className={TABLE_CLASS}>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('tpl.col.template')}</TableHead>
                  <TableHead className={COL_CLASS.category}>
                    {t('tpl.col.category')}
                  </TableHead>
                  <TableHead className={COL_CLASS.sort}>
                    {t('tpl.col.sort')}
                  </TableHead>
                  <TableHead className={COL_CLASS.status}>
                    {t('tpl.col.status')}
                  </TableHead>
                  <TableHead className={COL_CLASS.version}>
                    {t('tpl.col.version')}
                  </TableHead>
                  <TableHead className={COL_CLASS.updatedAt}>
                    {t('tpl.col.updatedAt')}
                  </TableHead>
                  <TableHead className={COL_CLASS.actions} />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <span className="flex items-center gap-2 font-medium">
                        <span className="text-lg leading-none">
                          {d.icon || '📄'}
                        </span>
                        <span className="truncate">{d.name}</span>
                      </span>
                    </TableCell>
                    <TableCell className="truncate text-xs text-muted-foreground">
                      {resolveCategoryLabel(d.category, categories, t)}
                    </TableCell>
                    <TableCell>
                      <Input
                        type="number"
                        step={1}
                        aria-label={`${d.name} ${t('tpl.col.sort')}`}
                        value={sortDrafts[d.id] ?? String(d.sort_order)}
                        onChange={(e) =>
                          setSortDrafts((prev) => ({
                            ...prev,
                            [d.id]: e.target.value,
                          }))
                        }
                        onBlur={() => saveSort(d)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            ;(e.target as HTMLInputElement).blur()
                          }
                        }}
                        className="h-7 w-16 px-2 text-center text-xs"
                      />
                    </TableCell>
                    <TableCell>
                      <TplStatus status={d.status} />
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      v{d.version}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatTime(d.updated_at)}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      <div className="inline-flex gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => edit(d.id)}
                        >
                          {t('common.edit')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => toggle(d)}
                        >
                          {d.status === 'enabled'
                            ? t('tpl.action.disable')
                            : t('tpl.action.enable')}
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-destructive hover:text-destructive"
                          onClick={() => del(d)}
                        >
                          {t('common.delete')}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <CardList>
            {rows.map((d) => (
              <ListCard key={d.id} onOpen={() => edit(d.id)}>
                <CardTitleRow>
                  <span className="w-6 shrink-0 text-center text-lg leading-none">
                    {d.icon || '📄'}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {d.name}
                  </span>
                  <TplStatus status={d.status} />
                  <CardMenu>
                    <DropdownMenuItem onSelect={() => toggle(d)}>
                      {d.status === 'enabled'
                        ? t('tpl.action.disable')
                        : t('tpl.action.enable')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      variant="destructive"
                      onSelect={() => del(d)}
                    >
                      {t('common.delete')}
                    </DropdownMenuItem>
                  </CardMenu>
                </CardTitleRow>
                <CardMetaRow className="pl-8">
                  <span className="truncate">
                    {resolveCategoryLabel(d.category, categories, t)} ·{' '}
                    {t('tpl.col.sort')} {d.sort_order} · v{d.version} ·{' '}
                    {t('tpl.updatedAtShort', {
                      time: formatTime(d.updated_at),
                    })}
                  </span>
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

function TplStatus({ status }: { status: string }) {
  const t = useT()
  return (
    <Badge variant={status === 'enabled' ? 'default' : 'secondary'}>
      {status === 'enabled' ? t('tpl.statusEnabled') : t('tpl.statusDisabled')}
    </Badge>
  )
}
