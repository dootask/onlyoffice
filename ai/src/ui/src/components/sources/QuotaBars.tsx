import type { AccountOverview } from "@/lib/gateway"
import { useI18n } from "@/lib/i18n-context"
import type { Translate } from "@/lib/i18n-core"
import { cn } from "@/lib/utils"

const HOUR = 3600000
const pad = (value: number) => String(value).padStart(2, "0")

const resetTime = (value: string | null | undefined, t: Translate) => {
  const date = new Date(value ?? "")
  if (Number.isNaN(date.getTime())) return ""
  const left = date.getTime() - Date.now()
  if (left < HOUR) return t("quota.minutes", { count: Math.max(0, Math.round(left / 60000)) })
  if (left < 24 * HOUR) return `${pad(date.getHours())}:${pad(date.getMinutes())}`
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 套餐里有哪些额度桶就显示哪些 */
export const QuotaBars = ({ overview: { buckets, credit } }: { overview: AccountOverview }) => {
  const { t } = useI18n()
  const hasBuckets = buckets.length > 0
  return (
    <div className="space-y-3">
      {hasBuckets && (
        <div className="space-y-3">
          {buckets.map(({ kind, remaining_ratio: ratio, next_reset_at: resetAt }) => {
            const percent = Math.floor(Math.min(1, Math.max(0, ratio)) * 100)
            const color = percent >= 50 ? "bg-primary" : percent >= 20 ? "bg-warning" : "bg-danger"
            const time = resetTime(resetAt, t)
            const label = kind === "rolling_5h" ? t("quota.rolling5h") : kind === "weekly" ? t("quota.weekly") : kind
            return (
              <div key={kind} className="space-y-1.5">
                <div className="flex flex-wrap justify-between gap-x-3 text-xs text-text-2">
                  <span>{label}</span>
                  <span className="tabular-nums">
                    {t("quota.remaining", { percent })}
                    {time && ` · ${t("quota.reset", { time })}`}
                  </span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-fill-strong">
                  <div className={cn("h-full rounded-full", color)} style={{ width: `${percent}%` }} />
                </div>
              </div>
            )
          })}
        </div>
      )}
      <div
        className={cn(
          "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-text-2",
          hasBuckets && "border-t border-separator pt-3",
        )}
      >
        <span className="flex items-center gap-1.5">
          <span>{t("quota.credit")}</span>
          {hasBuckets && credit.balance > 0 && (
            <span className="rounded bg-fill px-1.5 py-0.5 text-[11px] leading-none text-text-3">
              {t(credit.priority === "wallet_first" ? "quota.creditFirst" : "quota.chargeFirst")}
            </span>
          )}
        </span>
        <span className="font-semibold tabular-nums text-foreground">
          {t("quota.creditValue", { count: credit.balance })}
        </span>
      </div>
    </div>
  )
}
