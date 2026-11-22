import { LoadState } from "@/components/layout/LoadState"
import { Section } from "@/components/layout/Section"
import type { Employee } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import { loadUsage } from "@/lib/usage"
import { useResource } from "@/lib/use-resource"

const TOP = 10

interface RankRow {
  key: string
  name: string
  runs: number
}

const Ranking = ({ title, rows, total }: { title: string; rows: RankRow[]; total: number }) => {
  const { t } = useI18n()
  const rest = rows.slice(TOP)
  const shown = rest.length
    ? [
        ...rows.slice(0, TOP),
        {
          key: "others",
          name: t("usage.others", { count: rest.length }),
          runs: rest.reduce((sum, row) => sum + row.runs, 0),
        },
      ]
    : rows

  return (
    <Section title={title}>
      <ul className="space-y-3 rounded-2xl bg-block p-4">
        {!shown.length && <li className="py-4 text-center text-sm text-text-3">{t("usage.empty")}</li>}
        {shown.map(({ key, name, runs }) => {
          const share = total ? (runs / total) * 100 : 0
          const value = t("usage.runsValue", { count: runs })
          return (
            <li key={key} className="space-y-1.5" title={`${name} · ${value} · ${Math.round(share)}%`}>
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate">{name}</span>
                <span className="shrink-0 text-xs tabular-nums text-text-2">
                  {value} · {Math.round(share)}%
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

export const UsagePage = ({ employees }: { employees: Employee[] }) => {
  const { t } = useI18n()
  const { data, error, reload } = useResource(loadUsage)
  if (!data) return <LoadState error={error} onRetry={reload} />

  const { summary, names } = data
  const toRows = (items: { userid: number; runs: number }[], name: (id: number) => string) =>
    [...items]
      .sort((a, b) => b.runs - a.runs)
      .map(({ userid, runs }) => ({ key: String(userid), name: name(userid), runs }))
  const memberName = (id: number) => names.get(id) ?? `#${id}`
  const employeeName = (id: number) =>
    id ? (employees.find((employee) => employee.userid === id)?.name ?? memberName(id)) : t("usage.noEmployee")

  return (
    <div className="space-y-5 pb-2">
      <p className="text-xs text-text-3">{t("usage.recent", { days: summary.days })}</p>
      <dl className="grid grid-cols-2 gap-3">
        {([
          ["usage.runs", summary.runs],
          ["usage.members", summary.members],
        ] as const).map(([label, value]) => (
          <div key={label} className="rounded-2xl bg-block p-4">
            <dt className="text-xs text-text-2">{t(label)}</dt>
            <dd className="mt-1 text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="grid grid-cols-1 items-start gap-5 md:grid-cols-2">
        <Ranking title={t("usage.byEmployee")} rows={toRows(summary.employees, employeeName)} total={summary.runs} />
        <Ranking title={t("usage.byMember")} rows={toRows(summary.users, memberName)} total={summary.runs} />
      </div>
    </div>
  )
}
