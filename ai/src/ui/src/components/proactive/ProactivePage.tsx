import { useEffect, useState } from "react"
import { ArrowLeft, ChevronRight, Info, Loader2, Plus } from "lucide-react"
import { openDialog } from "@dootask/tools"

import { CustomSheet } from "./CustomSheet"
import { scheduleLabel } from "./schedule"
import { LoadState } from "@/components/layout/LoadState"
import { Page } from "@/components/layout/Page"
import { Row, Rows, Section } from "@/components/layout/Section"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { useBackLayer } from "@/lib/back-stack"
import { errorText } from "@/lib/errors"
import { useI18n } from "@/lib/i18n-context"
import { loadProactive, loadRuns, toggleProactive, type Custom, type Run } from "@/lib/proactive"
import { cn } from "@/lib/utils"
import { useFeedback } from "@/lib/use-feedback"
import { useResource } from "@/lib/use-resource"

const STATUS_TONE: Record<Run["status"], string> = {
  sent: "bg-primary-soft text-primary-text",
  empty: "bg-fill text-text-2",
  skipped: "bg-fill text-text-2",
  failed: "bg-fill text-danger-text",
}

/** 成员自己的主动消息：总暂停、固定项开关、自定义项、运行记录 */
export const ProactivePage = ({ parent, onClose }: { parent: string; onClose: () => void }) => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const { data, setData, error, reload } = useResource(loadProactive)
  const [switching, setSwitching] = useState("")
  const [editing, setEditing] = useState<{ custom: Custom | null } | null>(null)

  useBackLayer(true, onClose)

  const toggle = async (key: string, enabled: boolean) => {
    setSwitching(key)
    try {
      setData(await toggleProactive(key, enabled))
    } catch (reason) {
      showError(reason, t("common.saveFailed"))
    } finally {
      setSwitching("")
    }
  }

  const putCustom = (custom: Custom) =>
    setData((current) => {
      if (!current) return current
      const exists = current.customs.some((item) => item.id === custom.id)
      const customs = exists
        ? current.customs.map((item) => (item.id === custom.id ? custom : item))
        : [...current.customs, custom]
      return { ...current, customs }
    })

  const content = () => {
    if (!data) return <LoadState error={error} onRetry={reload} />
    const full = data.customs.length >= data.custom_limit
    const muted = data.paused || !data.enabled
    return (
      <div className="mx-auto max-w-3xl space-y-6 pb-2">
        <p className="text-sm text-text-2">{t("proactive.intro")}</p>
        {!data.enabled && (
          <div className="flex items-start gap-2 rounded-xl bg-block px-4 py-3 text-sm text-text-2">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
            {t("proactive.adminOff")}
          </div>
        )}

        <Rows>
          <Row title={t("proactive.receive")} hint={t("proactive.receiveHint")}>
            <Switch
              aria-label={t("proactive.receive")}
              checked={!data.paused}
              disabled={switching === "all"}
              onCheckedChange={(next) => void toggle("all", next)}
            />
          </Row>
        </Rows>

        <Section title={t("proactive.builtins")}>
          <Rows>
            {data.builtins.map((item) => (
              <Row
                key={item.key}
                title={
                  <span className={cn(muted && "text-text-3")}>
                    {t(`proactive.builtin.${item.key}`)}
                    <span className="ml-2 text-xs text-text-3">{scheduleLabel(item.schedule, t)}</span>
                  </span>
                }
                hint={t(`proactive.builtinHint.${item.key}`)}
              >
                <Switch
                  aria-label={t(`proactive.builtin.${item.key}`)}
                  checked={item.enabled}
                  disabled={switching === item.key}
                  onCheckedChange={(next) => void toggle(item.key, next)}
                />
              </Row>
            ))}
          </Rows>
        </Section>

        <Section
          title={t("proactive.customs")}
          hint={t("proactive.customCount", { count: data.customs.length, limit: data.custom_limit })}
          action={
            <Button
              type="button"
              size="sm"
              disabled={full}
              title={full ? t("proactive.full", { limit: data.custom_limit }) : undefined}
              onClick={() => setEditing({ custom: null })}
            >
              <Plus />
              {t("proactive.add")}
            </Button>
          }
        >
          <Rows>
            {!data.customs.length && <p className="py-6 text-center text-sm text-text-3">{t("proactive.customEmpty")}</p>}
            {data.customs.map((custom) => (
              <div key={custom.id} className="flex items-center gap-3 py-3">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => setEditing({ custom })}>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm", muted && "text-text-3")}>
                      {custom.title}
                      <span className="ml-2 text-xs text-text-3">{scheduleLabel(custom.schedule, t)}</span>
                    </span>
                    <span className="mt-0.5 line-clamp-2 text-xs text-text-2">{custom.prompt}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-text-3" />
                </button>
                <Switch
                  aria-label={custom.title}
                  checked={custom.enabled}
                  disabled={switching === String(custom.id)}
                  onCheckedChange={(next) => void toggle(String(custom.id), next)}
                />
              </div>
            ))}
          </Rows>
        </Section>

        <RunsSection />
      </div>
    )
  }

  return (
    <Page
      header={
        <div className="flex min-w-0 items-center gap-1 pr-capsule-inset">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-ml-2 h-capsule-height shrink-0"
            aria-label={t("common.back")}
            onClick={onClose}
          >
            <ArrowLeft />
          </Button>
          <h1 className="truncate text-xl font-semibold leading-capsule">
            <span className="font-normal text-text-3">{parent} / </span>
            {t("proactive.title")}
          </h1>
        </div>
      }
    >
      {content()}
      {editing && (
        <CustomSheet
          custom={editing.custom}
          onSaved={(custom) => {
            putCustom(custom)
            setEditing(null)
          }}
          onRemoved={(id) => {
            setData((current) => current && { ...current, customs: current.customs.filter((item) => item.id !== id) })
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </Page>
  )
}

const RunsSection = () => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const [runs, setRuns] = useState<Run[] | null>(null)
  const [error, setError] = useState("")
  const [page, setPage] = useState(1)
  const [next, setNext] = useState(false)
  const [loading, setLoading] = useState(false)

  const load = async (target: number) => {
    setLoading(true)
    setError("")
    try {
      const result = await loadRuns(target)
      setRuns((current) => (target === 1 ? result.data : [...(current ?? []), ...result.data]))
      setPage(target)
      setNext(result.next)
    } catch (reason) {
      if (target === 1) setError(errorText(reason, t("common.loadFailed")))
      else showError(reason, t("common.loadFailed"))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load(1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const title = (run: Run) => (run.key === "custom" ? run.title : t(`proactive.builtin.${run.key}`))
  const detail = (run: Run) => {
    const parts = [run.slot]
    if (run.status === "sent") {
      if (run.degraded) parts.push(t("proactive.degraded"))
      else if (run.headline) parts.push(run.headline)
    } else if (run.reason) {
      parts.push(run.reason)
    }
    return parts.join(" · ")
  }

  return (
    <Section title={t("proactive.runs")} hint={t("proactive.runsHint")}>
      {!runs ? (
        <LoadState error={error} onRetry={() => void load(1)} />
      ) : (
        <Rows>
          {!runs.length && <p className="py-6 text-center text-sm text-text-3">{t("proactive.runsEmpty")}</p>}
          {runs.map((run) => (
            <div key={run.id} className="flex items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-sm">{title(run)}</span>
                  <Badge className={cn("shrink-0", STATUS_TONE[run.status])}>{t(`proactive.status.${run.status}`)}</Badge>
                </div>
                <div className="mt-0.5 line-clamp-2 text-xs text-text-2">{detail(run)}</div>
              </div>
              {run.dialog_id > 0 && (
                <Button type="button" size="sm" variant="secondary" onClick={() => void openDialog(run.dialog_id).catch(() => {})}>
                  {t("proactive.view")}
                </Button>
              )}
            </div>
          ))}
          {next && (
            <div className="py-2 text-center">
              <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={() => void load(page + 1)}>
                {loading && <Loader2 className="animate-spin" />}
                {t("proactive.more")}
              </Button>
            </div>
          )}
        </Rows>
      )}
    </Section>
  )
}
