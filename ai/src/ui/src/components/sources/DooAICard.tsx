import { BuyButton } from "./BuyButton"
import { QuotaBars } from "./QuotaBars"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { sourceAvatar } from "@/data/sources"
import type { Dooai } from "@/hooks/use-dooai"
import { useI18n } from "@/lib/i18n-context"

export const DooAICard = ({ dooai, onSettings }: { dooai: Dooai; onSettings: () => void }) => {
  const { t } = useI18n()
  const { token, overview, failed } = dooai

  const subtitle = () => {
    if (!token) return t("account.notSignedIn")
    if (!overview) return failed ? t("account.loadFailed") : ""
    const { plan, store } = overview
    const name = plan.name || (store.bound ? "" : t("account.trial"))
    return [name, t(store.bound ? "sources.bound" : "sources.unbound")].filter(Boolean).join(" · ")
  }

  return (
    <div className="space-y-4 rounded-2xl bg-block p-4">
      <div className="flex flex-wrap items-center gap-3">
        <img src={sourceAvatar("dooai")} alt="" className="h-10 w-10 shrink-0 rounded-full bg-fill" />
        <div className="min-w-40 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-base font-medium">Doo AI</span>
            <span className="text-xs text-text-3">{t("sources.readyToUse")}</span>
            <Badge variant={token ? "default" : "secondary"}>{t(token ? "sources.active" : "sources.inactive")}</Badge>
          </div>
          <p className="mt-1 text-xs text-text-2">{subtitle()}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" size="sm" variant="secondary" onClick={onSettings}>
            {t("sources.settings")}
          </Button>
          {token && <BuyButton dooai={dooai} />}
        </div>
      </div>
      {token && overview && <QuotaBars overview={overview} />}
    </div>
  )
}
