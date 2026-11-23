import { useState } from "react"
import { ChevronRight } from "lucide-react"
import { toast } from "@dootask/tools"

import { LoadState } from "@/components/layout/LoadState"
import { Row, Rows, Section } from "@/components/layout/Section"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { useI18n } from "@/lib/i18n-context"
import { loadProactiveSetting, saveProactiveSetting, type ProactiveSetting } from "@/lib/proactive"
import { useFeedback } from "@/lib/use-feedback"
import { useResource } from "@/lib/use-resource"

const LIMIT_MIN = 1
const LIMIT_MAX = 100

/** 管理员：主动消息总开关、每人每天运行上限；自己的设置从这里进 */
export const ProactiveSettingSection = ({ onOpenMine }: { onOpenMine: () => void }) => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const { data, setData, error, reload } = useResource(loadProactiveSetting)
  const [saving, setSaving] = useState(false)
  const [limit, setLimit] = useState<string | null>(null)

  const save = async (values: Partial<ProactiveSetting>) => {
    setSaving(true)
    try {
      const next = await saveProactiveSetting(values)
      setData(next)
      setLimit(null)
      void toast.success(t("common.saved"))
    } catch (reason) {
      showError(reason, t("common.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const commitLimit = () => {
    if (!data || limit === null || Number(limit) === data.daily_limit) {
      setLimit(null)
      return
    }
    const value = Number(limit)
    if (!Number.isInteger(value) || value < LIMIT_MIN || value > LIMIT_MAX) {
      void toast.warning(t("proactive.dailyLimitInvalid"))
      setLimit(null)
      return
    }
    void save({ daily_limit: value })
  }

  return (
    <Section title={t("proactive.setting")} hint={t("proactive.settingHint")}>
      {!data ? (
        <LoadState error={error} onRetry={reload} />
      ) : (
        <Rows>
          <Row title={t("proactive.settingEnabled")} hint={t("proactive.settingEnabledHint")}>
            <Switch
              aria-label={t("proactive.settingEnabled")}
              checked={data.enabled}
              disabled={saving}
              onCheckedChange={(enabled) => void save({ enabled })}
            />
          </Row>
          <Row title={t("proactive.dailyLimit")} hint={t("proactive.dailyLimitHint")}>
            <Input
              type="number"
              inputMode="numeric"
              className="w-24 text-right"
              aria-label={t("proactive.dailyLimit")}
              min={LIMIT_MIN}
              max={LIMIT_MAX}
              disabled={saving}
              value={limit ?? data.daily_limit}
              onChange={(event) => setLimit(event.target.value)}
              onBlur={commitLimit}
              onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
            />
          </Row>
          <button type="button" className="flex min-h-14 w-full items-center gap-3 py-3 text-left" onClick={onOpenMine}>
            <span className="min-w-0 flex-1">
              <span className="block text-sm">{t("proactive.mine")}</span>
              <span className="mt-0.5 block text-xs text-text-2">{t("proactive.mineHint")}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-text-3" />
          </button>
        </Rows>
      )}
    </Section>
  )
}
