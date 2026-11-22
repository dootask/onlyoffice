import { TriangleAlert } from "lucide-react"

import { BuyButton } from "./BuyButton"
import type { Dooai } from "@/hooks/use-dooai"
import type { QuotaBucket } from "@/lib/gateway"
import { useI18n } from "@/lib/i18n-context"

export const QuotaBanner = ({ bucket, dooai }: { bucket: QuotaBucket; dooai: Dooai }) => {
  const { t } = useI18n()
  const { kind, remaining_ratio: ratio } = bucket
  const name = kind === "rolling_5h" ? t("quota.rolling5hShort") : kind === "weekly" ? t("quota.weeklyShort") : kind
  const text = t("sources.lowBanner", { bucket: name, percent: Math.floor(Math.max(0, ratio) * 100) })
  return (
    <div className="mr-capsule-side mt-3 flex items-center gap-3 rounded-lg bg-fill px-3 py-2 text-sm md:mr-4 lg:mr-7" role="status">
      <TriangleAlert className="h-4 w-4 shrink-0 text-warning" />
      <span className="min-w-0 flex-1">{text}</span>
      <BuyButton dooai={dooai} />
    </div>
  )
}
