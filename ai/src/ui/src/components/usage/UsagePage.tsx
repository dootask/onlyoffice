import { useState } from "react"

import { LoadState } from "@/components/layout/LoadState"
import { Row, Rows, Section } from "@/components/layout/Section"
import { Segmented } from "@/components/layout/Segmented"
import type { Employee } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import type { TranslationKey } from "@/lib/i18n-core"
import { loadUsage, type UsageCount, type UsageDays, type UsageSummary } from "@/lib/usage"
import { useResource } from "@/lib/use-resource"
import { cn } from "@/lib/utils"

const TOP = 10

const FEATURES = [
  "private",
  "floater",
  "group",
  "proactive",
  "project",
  "task",
  "compose",
  "invoke",
  "translate",
  "title",
  "transcribe",
  "background",
] as const

const useNumber = () => {
  const { lang } = useI18n()
  const compact = new Intl.NumberFormat(lang === "zh" ? "zh-CN" : "en", {
    notation: "compact",
    maximumFractionDigits: 1,
  })
  return (value: number) => (value < 10000 ? value.toLocaleString() : compact.format(value))
}

/** MM-DD */
const shortDate = (date: string) => date.slice(5)

interface RankRow extends UsageCount {
  key: string
  name: string
}

const Ranking = ({ title, rows, total }: { title: string; rows: RankRow[]; total: number }) => {
  const { t } = useI18n()
  const number = useNumber()
  const rest = rows.slice(TOP)
  const shown = rest.length
    ? [
        ...rows.slice(0, TOP),
        {
          key: "others",
          name: t("usage.others", { count: rest.length }),
          runs: rest.reduce((sum, row) => sum + row.runs, 0),
          tokens: rest.reduce((sum, row) => sum + row.tokens, 0),
        },
      ]
    : rows

  return (
    <Section title={title}>
      <ul className="space-y-3 rounded-2xl bg-block p-4">
        {!shown.length && <li className="py-4 text-center text-sm text-text-3">{t("usage.empty")}</li>}
        {shown.map(({ key, name, runs, tokens }) => {
          const share = total ? (runs / total) * 100 : 0
          const value = t("usage.runsValue", { count: number(runs) })
          const tokenText = tokens ? t("usage.tokensValue", { count: number(tokens) }) : ""
          return (
            <li key={key} className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate" title={name}>
                  {name}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-text-2">
                  {[value, tokenText, `${Math.round(share)}%`].filter(Boolean).join(" · ")}
                </span>
              </div>
              <div className="h-2">
                <div className="h-full min-w-0.5 rounded-r bg-primary" style={{ width: `${share}%` }} />
              </div>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

/** 每天的运行次数，悬停看当天次数和 token */
const Trend = ({ trend }: { trend: UsageSummary["trend"] }) => {
  const { t } = useI18n()
  const number = useNumber()
  const [active, setActive] = useState<number | null>(null)
  const max = Math.max(1, ...trend.map((day) => day.runs))
  const hovered = active === null ? null : trend[active]
  const ticks = [0, Math.floor((trend.length - 1) / 2), trend.length - 1]

  return (
    <Section title={t("usage.trend")}>
      <div className="rounded-2xl bg-block p-4">
        <div className="relative" onMouseLeave={() => setActive(null)}>
          <div
            className="flex h-36 items-end gap-0.5 border-b border-separator"
            role="list"
            aria-label={t("usage.trend")}
          >
            {trend.map((day, index) => (
              <div
                key={day.date}
                role="listitem"
                aria-label={`${day.date} · ${t("usage.runsValue", { count: day.runs })}`}
                className="flex h-full min-w-0 flex-1 items-end justify-center"
                onMouseEnter={() => setActive(index)}
              >
                <div
                  className={cn(
                    "w-full max-w-10 rounded-t bg-primary transition-opacity",
                    active !== null && active !== index && "opacity-40",
                  )}
                  style={{
                    height: day.runs ? `max(2px, ${(day.runs / max) * 100}%)` : 0,
                  }}
                />
              </div>
            ))}
          </div>
          {hovered && active !== null && (
            <div
              className="pointer-events-none absolute top-0 z-10 -translate-x-1/2 whitespace-nowrap rounded-lg bg-overlay px-2.5 py-1.5 text-xs shadow-overlay"
              style={{
                left: `clamp(3rem, ${((active + 0.5) / trend.length) * 100}%, calc(100% - 3rem))`,
              }}
            >
              <div className="text-text-2">{hovered.date}</div>
              <div className="mt-0.5 tabular-nums">{t("usage.runsValue", { count: number(hovered.runs) })}</div>
              {hovered.tokens > 0 && (
                <div className="tabular-nums text-text-2">
                  {t("usage.tokensValue", { count: number(hovered.tokens) })}
                </div>
              )}
            </div>
          )}
        </div>
        <div className="relative mt-1.5 h-4 text-xs tabular-nums text-text-3">
          {ticks.map((index, order) => (
            <span
              key={order}
              className={cn("absolute", order === 0 ? "left-0" : order === 2 ? "right-0" : "-translate-x-1/2")}
              style={order === 1 ? { left: `${((index + 0.5) / trend.length) * 100}%` } : undefined}
            >
              {shortDate(trend[index].date)}
            </span>
          ))}
        </div>
      </div>
    </Section>
  )
}

const Summary = ({ days, employees }: { days: UsageDays; employees: Employee[] }) => {
  const { t } = useI18n()
  const number = useNumber()
  const { data, error, reload } = useResource(() => loadUsage(days))
  if (!data) return <LoadState error={error} onRetry={reload} />

  const { summary, names } = data
  const memberName = (id: number) => names.get(id) ?? `#${id}`
  const employeeName = (id: number) => employees.find((employee) => employee.userid === id)?.name ?? memberName(id)
  const featureName = (feature: string) =>
    (FEATURES as readonly string[]).includes(feature) ? t(`usage.feature.${feature}` as TranslationKey) : feature
  const toRows = (items: (UsageCount & { userid: number })[], name: (id: number) => string) =>
    items.map(({ userid, ...count }) => ({
      key: String(userid),
      name: name(userid),
      ...count,
    }))

  return (
    <>
      <dl className="grid grid-cols-3 gap-3">
        {(
          [
            ["usage.runs", summary.runs],
            ["usage.tokens", summary.tokens],
            ["usage.members", summary.members],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="min-w-0 rounded-2xl bg-block p-4">
            <dt className="truncate text-xs text-text-2">{t(label)}</dt>
            <dd className="mt-1 truncate text-2xl font-semibold tabular-nums">{number(value)}</dd>
          </div>
        ))}
      </dl>
      <Trend trend={summary.trend} />
      <Ranking
        title={t("usage.byFeature")}
        rows={summary.features.map(({ feature, ...count }) => ({
          key: feature,
          name: featureName(feature),
          ...count,
        }))}
        total={summary.runs}
      />
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
        <Ranking title={t("usage.byEmployee")} rows={toRows(summary.employees, employeeName)} total={summary.runs} />
        <Ranking title={t("usage.byMember")} rows={toRows(summary.users, memberName)} total={summary.runs} />
      </div>
      {summary.limited.length > 0 && (
        <Section title={t("usage.limited")} hint={t("usage.limitedHint")}>
          <Rows>
            {summary.limited.map((row) => (
              <Row
                key={`${row.userid}-${row.employee}`}
                title={`${memberName(row.userid)} · ${employeeName(row.employee)}`}
                hint={t("usage.limitedDetail", {
                  days: row.days,
                  date: shortDate(row.last_date),
                })}
              >
                <span className="text-sm tabular-nums text-text-2">
                  {t("usage.limitedTimes", { count: row.times })}
                </span>
              </Row>
            ))}
          </Rows>
        </Section>
      )}
    </>
  )
}

export const UsagePage = ({ employees }: { employees: Employee[] }) => {
  const { t } = useI18n()
  const [days, setDays] = useState<UsageDays>(30)

  return (
    <div className="space-y-5 pb-2">
      <Segmented<`${UsageDays}`>
        value={`${days}`}
        options={[
          { value: "7", label: t("usage.recent", { days: 7 }) },
          { value: "30", label: t("usage.recent", { days: 30 }) },
        ]}
        onChange={(value) => setDays(Number(value) as UsageDays)}
      />
      <Summary key={days} days={days} employees={employees} />
    </div>
  )
}
