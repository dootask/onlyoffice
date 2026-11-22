import { useState } from "react"

import { Row } from "@/components/layout/Section"
import { Switch } from "@/components/ui/switch"
import { loadFloatButtonVisible, saveFloatButtonVisible } from "@/lib/float-button"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"
import { useResource } from "@/lib/use-resource"

export const FloatButtonRow = () => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const { data, setData } = useResource(loadFloatButtonVisible)
  const [saving, setSaving] = useState(false)

  const change = async (visible: boolean) => {
    setSaving(true)
    try {
      await saveFloatButtonVisible(visible)
      setData(visible)
    } catch (error) {
      showError(error, t("common.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Row title={t("settings.floatButton")} hint={t("settings.floatButtonHint")}>
      <Switch
        aria-label={t("settings.floatButton")}
        checked={data ?? true}
        disabled={saving || data === null}
        onCheckedChange={(next) => void change(next)}
      />
    </Row>
  )
}
