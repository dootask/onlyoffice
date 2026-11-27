import { createFileRoute } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { useDooTask } from '#/lib/dootask'
import { confirmDialog, notifyError, notifySuccess } from '#/lib/dialogs'
import {
  fmtBytes,
  fmtDuration,
  fmtNum,
  makeT,
  resolveLocale,
  type Locale,
  type MsgKey,
} from '#/lib/i18n'
import type { CoverageRow, DashboardStatus } from '#/lib/status'
import { Btn, Card, CardHeader, Chip, Dot, Progress } from '#/components/ui'
import { fieldBaseClass, fieldSizeClass } from '#/components/ui/controls'
import { cn } from '#/lib/utils'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'

export const Route = createFileRoute('/')({
  validateSearch: (s: Record<string, unknown>) => ({
    lang: typeof s.lang === 'string' ? s.lang : undefined,
  }),
  component: Dashboard,
})

interface FailureItem {
  id: number
  data_type: string
  data_id: number
  action: string
  error_message: string | null
  retry_count: number
  nextRetryInMinutes: number
}

interface TestHit {
  id: number
  snippet: string
  score: number
  source: 'fulltext' | 'vector' | 'both'
}

const REFRESH_SECONDS = 10
// 预计清完时间不足 10 分钟时不展示（积压很小，没有参考价值）
const ETA_SHOW_MIN_SEC = 600

const TYPE_ICONS: Record<string, string> = {
  msg: '💬',
  file: '📄',
  task: '✅',
  project: '📁',
  user: '👤',
}
const TYPE_LABEL_KEYS: Record<string, MsgKey> = {
  msg: 'typeMsg',
  file: 'typeFile',
  task: 'typeTask',
  project: 'typeProject',
  user: 'typeUser',
}
const TASK_LABEL_KEYS: Record<string, MsgKey> = {
  msg: 'taskMsg',
  file: 'taskFile',
  task: 'taskTask',
  project: 'taskProject',
  user: 'taskUser',
  retry: 'taskRetry',
}

function Dashboard() {
  const { lang } = Route.useSearch()
  const locale: Locale = resolveLocale(lang)
  const t = makeT(locale)
  useDooTask()

  const [status, setStatus] = useState<DashboardStatus | null>(null)
  const [failures, setFailures] = useState<Array<FailureItem>>([])
  const [authError, setAuthError] = useState<number | null>(null)
  const [countdown, setCountdown] = useState(REFRESH_SECONDS)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  // 脱离宿主时 notifySuccess/notifyError 的兜底展示
  const showToast = useCallback((msg: string) => {
    setToast(msg)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 4000)
  }, [])

  const refresh = useCallback(async () => {
    setCountdown(REFRESH_SECONDS)
    try {
      const [s, f] = await Promise.all([
        api<DashboardStatus>('/status'),
        api<Array<FailureItem>>('/failures?limit=20'),
      ])
      setStatus(s)
      setFailures(f)
      setAuthError(null)
    } catch (e) {
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setAuthError(e.status)
      }
    }
  }, [])

  useEffect(() => {
    void refresh()
    // 每秒递减的真实倒计时，归零即刷新（手动操作触发的 refresh 也会重置它）
    const timer = setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void refresh()
          return REFRESH_SECONDS
        }
        return prev - 1
      })
    }, 1000)
    return () => clearInterval(timer)
  }, [refresh])

  if (authError) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 text-center text-sm text-text-2">
        {authError === 403 ? t('notAdmin') : t('unauthorized')}
      </div>
    )
  }

  return (
    <div className="page max-w-5xl mx-auto space-y-4">
      <Header t={t} status={status} countdown={countdown} />
      <Overview t={t} locale={locale} status={status} />
      <Coverage t={t} locale={locale} status={status} refresh={refresh} showToast={showToast} />
      <div className="grid lg:grid-cols-2 gap-4">
        <SyncTasks t={t} locale={locale} status={status} refresh={refresh} showToast={showToast} />
        <FailureQueue
          t={t}
          locale={locale}
          status={status}
          failures={failures}
          refresh={refresh}
          showToast={showToast}
        />
      </div>
      <SearchTest t={t} />
      <DangerZone t={t} refresh={refresh} showToast={showToast} />
      <div className="text-center text-xs text-text-4 pb-2">
        {t('adminOnly')}
      </div>
      {toast ? (
        <div className="fixed bottom-[calc(var(--safe-area-bottom)+24px)] left-1/2 -translate-x-1/2 z-50 bg-overlay text-foreground text-xs rounded-full px-4 py-2 shadow-overlay">
          {toast}
        </div>
      ) : null}
    </div>
  )
}

type T = ReturnType<typeof makeT>

function Header({
  t,
  status,
  countdown,
}: {
  t: T
  status: DashboardStatus | null
  countdown: number
}) {
  const online = status?.engine.online
  return (
    // 和主程序胶囊同一条中线，右边让出胶囊
    <div className="page-head gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <h1 className="text-lg font-semibold truncate">{t('title')}</h1>
        {status ? (
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-full px-2.5 py-0.5 shrink-0 ${
              online ? 'text-primary-text bg-primary-soft' : 'text-danger-text bg-danger-soft'
            }`}
          >
            <Dot color={online ? 'green' : 'red'} />
            {online ? t('engineOnline') : t('engineOffline')}
          </span>
        ) : null}
      </div>
      <div className="text-xs text-text-3 tabular-nums hidden sm:block">
        {t('autoRefresh', { n: countdown })}
      </div>
    </div>
  )
}

function Overview({
  t,
  locale,
  status,
}: {
  t: T
  locale: Locale
  status: DashboardStatus | null
}) {
  const s = status
  const vs = s?.vectorService
  const modelMismatch = Boolean(
    vs?.cachedModel && vs?.storedModel && vs.cachedModel !== vs.storedModel,
  )
  const failTotal = s?.failures.total ?? 0
  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <Card className="p-5">
        <div className="text-xs text-text-3 mb-1">{t('cardEngine')}</div>
        <div className="text-lg font-semibold truncate">
          {s ? `Manticore ${s.engine.version || '—'}` : '…'}
        </div>
        <div className="text-xs text-text-2 mt-1 truncate">
          {s
            ? `${t('up')} ${fmtDuration(locale, s.engine.uptimeSec)} · ${t('disk')} ${fmtBytes(s.engine.diskBytes)}`
            : ''}
        </div>
      </Card>
      <Card className="p-5">
        <div className="text-xs text-text-3 mb-1">{t('cardVector')}</div>
        <div className="text-lg font-semibold flex items-center gap-2">
          {s ? (vs?.reachable ? t('ok') : t('unreachable')) : '…'}
          {s ? <Dot color={vs?.reachable ? 'green' : 'red'} /> : null}
        </div>
        <div className="text-xs text-text-2 mt-1 truncate">
          {vs?.model || vs?.cachedModel || '—'}
          {vs?.dims ? ` · ${vs.dims} ${t('dims')}` : ''}
        </div>
        {modelMismatch ? (
          <div className="text-xs text-warning-text mt-0.5">{t('modelMismatch')}</div>
        ) : null}
      </Card>
      <Card className="p-5">
        <div className="text-xs text-text-3 mb-1">{t('cardIndexed')}</div>
        <div className="text-lg font-semibold">
          {s ? fmtNum(s.totals.indexed) : '…'}{' '}
          <span className="text-sm font-normal text-text-3">{t('unit')}</span>
        </div>
        <div className="text-xs text-text-2 mt-1">
          {s?.totals.ratePerMin ? t('perMinNow', { n: fmtNum(s.totals.ratePerMin) }) : ''}
        </div>
      </Card>
      <Card
        className={`p-5 ${failTotal > 0 ? 'bg-warning-soft' : ''}`}
      >
        <div className="text-xs text-text-3 mb-1">{t('cardFailures')}</div>
        <div
          className={`text-lg font-semibold ${failTotal > 0 ? 'text-warning-text' : ''}`}
        >
          {s ? fmtNum(failTotal) : '…'}{' '}
          <span className="text-sm font-normal text-text-3">{t('unit')}</span>
        </div>
        <div className="text-xs text-text-2 mt-1">
          {s
            ? failTotal > 0 && s.failures.oldestAgeSec != null
              ? `${t('oldestAgo', { t: fmtDuration(locale, s.failures.oldestAgeSec) })} · ${t('autoRetrying')}`
              : t('noFailures')
            : ''}
        </div>
      </Card>
    </div>
  )
}

function Coverage({
  t,
  locale,
  status,
  refresh,
  showToast,
}: {
  t: T
  locale: Locale
  status: DashboardStatus | null
  refresh: () => Promise<void>
  showToast: (m: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const history = status?.totals.history ?? []
  const deltas: Array<number> = []
  for (let i = 1; i < history.length; i++) {
    const mins = (history[i].t - history[i - 1].t) / 60_000
    deltas.push(mins > 0 ? Math.max(0, (history[i].total - history[i - 1].total) / mins) : 0)
  }
  const maxDelta = Math.max(1, ...deltas)

  const askRefill = async (type: string) => {
    const okd = await confirmDialog({
      title: t('refillConfirmTitle', { type: makeTypeLabel(t, type) }),
      content: t('refillConfirmDesc'),
      okText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!okd) return
    setBusy(true)
    try {
      await api('/refill', { method: 'POST', json: { type } })
      void notifySuccess(t('refillStarted'), showToast)
      await refresh()
    } catch (e) {
      void notifyError(e instanceof Error ? e.message : t('loadFailed'), showToast)
    } finally {
      setBusy(false)
    }
  }

  const stateChip = (row: CoverageRow) =>
    row.state === 'synced' ? (
      <Chip tone="green">{t('synced')}</Chip>
    ) : row.state === 'offline' ? (
      <Chip tone="red">{t('stateOffline')}</Chip>
    ) : row.state === 'unloaded' ? (
      <Chip tone="amber">{t('stateUnloaded')}</Chip>
    ) : row.state === 'missing' ? (
      <Chip tone="red">{t('missing')}</Chip>
    ) : (
      <Chip tone="blue">
        {t('syncing')}
        {row.ratePerMin ? ` · ${t('rowsPerMin', { n: fmtNum(row.ratePerMin) })}` : ''}
        {row.etaMinutes
          ? ` · ${t('etaAbout', { t: fmtDuration(locale, row.etaMinutes * 60) })}`
          : ''}
      </Chip>
    )

  return (
    <Card>
      <CardHeader title={t('coverage')} hint={t('coverageHint')} />
      <div className="hidden md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-text-3 border-b border-separator">
              <th className="text-left font-medium px-5 py-2 whitespace-nowrap">{t('colType')}</th>
              <th className="text-right font-medium px-3 py-2 whitespace-nowrap">{t('colSource')}</th>
              <th className="text-right font-medium px-3 py-2 whitespace-nowrap">{t('colIndexed')}</th>
              <th className="text-left font-medium px-4 py-2 w-52">{t('colCoverage')}</th>
              <th className="text-left font-medium px-3 py-2 whitespace-nowrap">{t('colState')}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-separator">
            {(status?.coverage ?? []).map((row) => (
              <tr key={row.type}>
                <td className="px-5 py-3 font-medium whitespace-nowrap">
                  {TYPE_ICONS[row.type]} {t(TYPE_LABEL_KEYS[row.type])}
                </td>
                <td className="px-3 py-3 text-right text-text-2 whitespace-nowrap">
                  {fmtNum(row.source)}
                </td>
                <td className="px-3 py-3 text-right whitespace-nowrap">{fmtNum(row.indexed)}</td>
                <td className="px-4 py-3">
                  <Progress percent={row.percent} tone={row.state === 'synced' ? 'green' : 'blue'} />
                </td>
                <td className="px-3 py-3 whitespace-nowrap">
                  {stateChip(row)}
                </td>
                <td className="px-3 py-3 text-right whitespace-nowrap">
                  <Btn className="min-w-12" busy={busy} onClick={() => void askRefill(row.type)}>
                    {t('refill')}
                  </Btn>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* 窄屏：每类一张卡片，状态 → 进度 → 数量与重灌，不用横向滚动 */}
      <div className="md:hidden divide-y divide-separator">
        {(status?.coverage ?? []).map((row) => (
          <div key={row.type} className="px-5 py-3">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-sm whitespace-nowrap">
                {TYPE_ICONS[row.type]} {t(TYPE_LABEL_KEYS[row.type])}
              </span>
              {stateChip(row)}
            </div>
            <div className="mt-2">
              <Progress percent={row.percent} tone={row.state === 'synced' ? 'green' : 'blue'} />
            </div>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="text-xs text-text-3 tabular-nums truncate">
                {t('colIndexed')} {fmtNum(row.indexed)} / {t('colSource')} {fmtNum(row.source)}
              </span>
              <Btn className="min-w-12" busy={busy} onClick={() => void askRefill(row.type)}>
                {t('refill')}
              </Btn>
            </div>
          </div>
        ))}
      </div>
      {deltas.length >= 2 ? (
        <div className="px-5 py-3 border-t border-separator flex items-end gap-3">
          <span className="text-xs text-text-3 pb-0.5 shrink-0">
            {t('writeRate')}
          </span>
          <div className="flex items-end gap-[3px] h-8 flex-1 overflow-hidden">
            {deltas.slice(-30).map((d, i) => (
              <div
                key={i}
                className="w-2 bg-info/40 rounded-sm shrink-0"
                style={{ height: `${Math.max(6, Math.round((d / maxDelta) * 100))}%` }}
              />
            ))}
          </div>
          <span className="text-xs text-text-2 pb-0.5 shrink-0">
            {t('rowsPerMin', { n: fmtNum(Math.round(deltas[deltas.length - 1])) })}
          </span>
        </div>
      ) : null}
    </Card>
  )
}

function makeTypeLabel(t: T, type: string): string {
  return t(TYPE_LABEL_KEYS[type] ?? 'typeMsg')
}

function SyncTasks({
  t,
  locale,
  status,
  refresh,
  showToast,
}: {
  t: T
  locale: Locale
  status: DashboardStatus | null
  refresh: () => Promise<void>
  showToast: (m: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const cron = status?.cron

  const clearLocks = async () => {
    setBusy(true)
    try {
      const r = await api<{ cleared: number }>('/locks/clear', { method: 'POST' })
      void notifySuccess(t('clearLocksDone', { n: r.cleared }), showToast)
      await refresh()
    } catch (e) {
      void notifyError(e instanceof Error ? e.message : t('loadFailed'), showToast)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader
        title={t('syncTasks')}
        right={
          <span className="text-xs text-text-3">
            {cron
              ? cron.lastRunAgoSec == null
                ? t('cronUnknown')
                : cron.healthy
                  ? `${t('cronHeartbeat', { t: fmtDuration(locale, cron.lastRunAgoSec) })} ✓`
                  : t('cronStale', { t: fmtDuration(locale, cron.lastRunAgoSec) })
              : ''}
          </span>
        }
      />
      <div className="divide-y divide-separator text-sm">
        {(status?.syncTasks ?? []).map((task) => (
          <div
            key={task.key}
            className={`px-5 py-2.5 flex items-center justify-between gap-2 ${
              task.stuck ? 'bg-danger-soft' : ''
            }`}
          >
            <span className="flex items-center gap-2 flex-wrap">
              {t(TASK_LABEL_KEYS[task.key] ?? 'taskRetry')}
              {task.stuck ? (
                <Chip tone="red">{t('stuck', { t: fmtDuration(locale, task.ageSec ?? 0) })}</Chip>
              ) : null}
            </span>
            {task.stuck ? (
              <Btn tone="danger" busy={busy} onClick={() => void clearLocks()}>
                {t('clearLocks')}
              </Btn>
            ) : task.running ? (
              <Chip tone="blue">{t('running', { t: fmtDuration(locale, task.ageSec ?? 0) })}</Chip>
            ) : (
              <Chip tone="gray">{t('idle')}</Chip>
            )}
          </div>
        ))}
      </div>
    </Card>
  )
}

function FailureQueue({
  t,
  locale,
  status,
  failures,
  refresh,
  showToast,
}: {
  t: T
  locale: Locale
  status: DashboardStatus | null
  failures: Array<FailureItem>
  refresh: () => Promise<void>
  showToast: (m: string) => void
}) {
  const [busy, setBusy] = useState(false)
  const total = status?.failures.total ?? 0
  const etaSec = status?.failures.etaSec ?? 0
  const byTypeEntries = Object.entries(status?.failures.byType ?? {}).filter(([, n]) => n > 0)

  // 清空 = 放弃补齐，数据之后不会再被自动写入索引；type 缺省为全部类型
  const askClear = async (type?: string) => {
    const n = type ? (status?.failures.byType[type] ?? 0) : total
    const okd = await confirmDialog({
      title: t('clearConfirmTitle'),
      content: t('clearConfirmDesc', {
        scope: type ? makeTypeLabel(t, type) : t('clearScopeAll'),
        n: fmtNum(n),
      }),
      okText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!okd) return
    await act(async () => {
      const r = await api<{ deleted: number }>(`/failures${type ? `?type=${type}` : ''}`, {
        method: 'DELETE',
      })
      void notifySuccess(t('clearDone', { n: fmtNum(r.deleted) }), showToast)
    })
  }

  const askRetryAll = async () => {
    const okd = await confirmDialog({
      title: t('retryConfirmTitle'),
      content: t('retryConfirmDesc', { n: fmtNum(total) }),
      okText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!okd) return
    await act(() => api('/failures', { method: 'POST' }), t('retryAllDone'))
  }

  const act = async (fn: () => Promise<unknown>, okMsg?: string) => {
    setBusy(true)
    try {
      await fn()
      if (okMsg) void notifySuccess(okMsg, showToast)
      await refresh()
    } catch (e) {
      void notifyError(e instanceof Error ? e.message : t('loadFailed'), showToast)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className='flex flex-col'>
      <CardHeader
        title={
          <>
            {t('failureQueue')}{' '}
            <span className="text-xs font-normal text-text-3 ml-1">{fmtNum(total)}</span>
          </>
        }
        right={
          total > 0 ? (
            <div className="flex items-center gap-2 shrink-0">
              <Btn busy={busy} onClick={() => void askRetryAll()}>
                {t('retryAll')}
              </Btn>
              {/* 清空是破坏性操作：收进下拉里选范围，选中后再弹确认框，避免与「重试」并排被误点 */}
              <Select
                value=""
                disabled={busy}
                onValueChange={(v) => void askClear(v === 'all' ? undefined : v)}
              >
                <SelectTrigger size="sm" className="text-xs">
                  <SelectValue placeholder={t('clearQueue')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('clearScopeAll')}</SelectItem>
                  {byTypeEntries.map(([type, n]) => (
                    <SelectItem key={type} value={type}>
                      {makeTypeLabel(t, type)} · {fmtNum(n)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : undefined
        }
      />
      {total > 0 ? (
        <div className="px-5 py-2 border-b border-separator flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-text-3">
          <span>
            {byTypeEntries
              .map(([type, n]) => `${TYPE_ICONS[type] ?? ''} ${makeTypeLabel(t, type)} ${fmtNum(n)}`)
              .join('  ·  ')}
          </span>
          {etaSec >= ETA_SHOW_MIN_SEC ? (
            <span>{t('drainEta', { t: fmtDuration(locale, etaSec) })}</span>
          ) : null}
        </div>
      ) : null}
      {failures.length === 0 ? (
        <div className="flex flex-1 items-center justify-center px-5 py-8 text-xs text-text-3">
          {t('emptyQueue')} 🎉
        </div>
      ) : (
        <div className="divide-y divide-separator text-sm max-h-96 overflow-y-auto overscroll-contain">
          {failures.map((f) => (
            <div key={f.id} className="px-5 py-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-xs">
                  {TYPE_ICONS[f.data_type] ?? ''} {makeTypeLabel(t, f.data_type)} #{f.data_id}{' '}
                  <span className="text-text-3 font-normal">
                    · {f.action === 'delete' ? t('actionDelete') : t('actionSync')}
                  </span>
                </span>
                <span className="flex gap-1 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    className="text-xs text-text-3 hover:text-info-text px-1.5 pointer-coarse:py-1.5 disabled:opacity-50"
                    onClick={() =>
                      void act(() => api(`/failures/${f.id}`, { method: 'POST' }), t('retryAllDone'))
                    }
                  >
                    {t('retry')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="text-xs text-text-3 hover:text-danger-text px-1.5 pointer-coarse:py-1.5 disabled:opacity-50"
                    onClick={() => void act(() => api(`/failures/${f.id}`, { method: 'DELETE' }))}
                  >
                    {t('del')}
                  </button>
                </span>
              </div>
              <div className="text-xs text-text-3 mt-0.5 truncate">
                {f.error_message || '—'} · {t('retriedTimes', { n: f.retry_count })} ·{' '}
                {f.nextRetryInMinutes > 0
                  ? t('nextRetryIn', { n: f.nextRetryInMinutes })
                  : t('nextRetryNow')}
              </div>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

function SearchTest({ t }: { t: T }) {
  const [q, setQ] = useState('')
  const [type, setType] = useState('msg')
  const [mode, setMode] = useState('hybrid')
  const [hits, setHits] = useState<Array<TestHit> | null>(null)
  const [tookMs, setTookMs] = useState(0)
  const [busy, setBusy] = useState(false)

  const run = async () => {
    if (!q.trim()) return
    setBusy(true)
    try {
      const r = await api<{ hits: Array<TestHit>; tookMs: number }>(
        `/search-test?q=${encodeURIComponent(q)}&type=${type}&mode=${mode}`,
      )
      setHits(r.hits)
      setTookMs(r.tookMs)
    } catch (e) {
      setHits([])
      setTookMs(0)
      console.error(e)
    } finally {
      setBusy(false)
    }
  }

  const srcLabel = (s: TestHit['source']) =>
    s === 'both' ? t('srcBoth') : s === 'vector' ? t('srcVector') : t('srcFulltext')

  return (
    <Card>
      <CardHeader title={t('searchTest')} hint={t('searchTestHint')} />
      <div className="px-5 pb-5 space-y-4">
        {/* flex-wrap：空间不够时控件组整体换行，输入框靠 min-w 保住宽度不被挤压 */}
        <div className="flex flex-wrap gap-2">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void run()}
            className={cn(fieldBaseClass, fieldSizeClass, 'flex-1 min-w-56')}
            placeholder={t('queryPlaceholder')}
          />
          <div className="flex gap-2">
            <Select value={type} onValueChange={setType}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(['msg', 'file', 'task', 'project', 'user'] as const).map((v) => (
                  <SelectItem key={v} value={v}>
                    {t(TYPE_LABEL_KEYS[v])}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={mode} onValueChange={setMode}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="hybrid">{t('modeHybrid')}</SelectItem>
                <SelectItem value="fulltext">{t('modeFulltext')}</SelectItem>
                <SelectItem value="vector">{t('modeVector')}</SelectItem>
              </SelectContent>
            </Select>
            <Btn tone="primary" size="default" busy={busy} onClick={() => void run()} className="min-w-15">
              {t('search')}
            </Btn>
          </div>
        </div>
        {busy ? (
          <div className="flex items-center justify-center py-6">
            <Loader2 className="size-5 animate-spin text-text-3" />
          </div>
        ) : hits !== null ? (
          hits.length === 0 ? (
            <div className="text-center text-xs text-text-3 py-4">{t('noHits')}</div>
          ) : (
            <div className="space-y-2">
              <div className="text-xs text-text-3">{t('tookMs', { n: tookMs })}</div>
              {hits.map((h, i) => (
                <div
                  key={`${h.id}-${i}`}
                  className="flex items-center gap-3 text-sm bg-fill rounded-lg px-3 py-2"
                >
                  <span className="text-xs text-text-3 shrink-0">#{i + 1}</span>
                  <span className="flex-1 truncate">{h.snippet || `id=${h.id}`}</span>
                  <span className="text-xs text-text-3 shrink-0 hidden sm:inline">
                    {srcLabel(h.source)} {h.score.toFixed(2)}
                  </span>
                  <div className="w-16 h-1.5 bg-fill-button rounded-full shrink-0 hidden sm:block">
                    <div
                      className={`h-full rounded-full ${h.source === 'fulltext' ? 'bg-info' : 'bg-primary'}`}
                      style={{ width: `${Math.min(100, Math.round(h.score * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )
        ) : null}
      </div>
    </Card>
  )
}

function DangerZone({
  t,
  refresh,
  showToast,
}: {
  t: T
  refresh: () => Promise<void>
  showToast: (m: string) => void
}) {
  const [busy, setBusy] = useState(false)

  const askRebuild = async () => {
    // 破坏性大：连续两次 modalConfirm
    const first = await confirmDialog({
      title: t('rebuildTitle'),
      content: t('rebuildDesc'),
      okText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!first) return
    const second = await confirmDialog({
      title: t('rebuildAgainTitle'),
      content: t('rebuildAgainDesc'),
      okText: t('confirm'),
      cancelText: t('cancel'),
    })
    if (!second) return
    setBusy(true)
    try {
      await api('/rebuild', { method: 'POST', json: { confirm: 'REBUILD' } })
      void notifySuccess(t('rebuildStarted'), showToast)
      await refresh()
    } catch (e) {
      void notifyError(e instanceof Error ? e.message : t('loadFailed'), showToast)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <div className="px-5 h-14 flex items-center">
        <h2 className="text-sm font-semibold text-danger-text">{t('dangerZone')}</h2>
      </div>
      <div className="px-5 pb-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="text-sm font-medium">{t('rebuildTitle')}</div>
          <div className="text-xs text-text-3 mt-0.5">{t('rebuildDesc')}</div>
        </div>
        <Btn
          tone="danger"
          size="default"
          busy={busy}
          onClick={() => void askRebuild()}
          className="shrink-0 self-start sm:self-auto"
        >
          {t('rebuildBtn')}
        </Btn>
      </div>
    </Card>
  )
}
