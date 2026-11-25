import { useState } from "react"

import { LoadState } from "@/components/layout/LoadState"
import { Row, Rows, Section } from "@/components/layout/Section"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  groupBySource,
  loadBackgroundModels,
  modelKey,
  saveBackgroundModel,
  type BackgroundFeature,
  type EnabledModel,
} from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"
import { useResource } from "@/lib/use-resource"

const AUTO = "auto"

const describe = (model: EnabledModel) => `${model.source} · ${model.label}`

/** 翻译、会话标题、语音转文字这些不经过员工的功能各用哪个模型 */
export const BackgroundModelsSection = () => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const { data, setData, error, reload } = useResource(loadBackgroundModels)
  const [saving, setSaving] = useState("")

  const change = async (feature: BackgroundFeature, value: string) => {
    const choice = value === AUTO ? null : (feature.options.find((model) => modelKey(model) === value) ?? null)
    setSaving(feature.key)
    try {
      setData(await saveBackgroundModel(feature.key, choice && { type: choice.type, name: choice.name }))
    } catch (reason) {
      showError(reason, t("common.saveFailed"))
    } finally {
      setSaving("")
    }
  }

  const hint = (feature: BackgroundFeature) => {
    if (!feature.current) {
      return t("background.none")
    }
    return feature.choice ? describe(feature.current) : t("background.autoCurrent", { model: describe(feature.current) })
  }

  return (
    <Section title={t("background.title")} hint={t("background.hint")}>
      {!data ? (
        <LoadState error={error} onRetry={reload} />
      ) : (
        <Rows>
          {data.features.map((feature) => (
            <Row key={feature.key} title={t(`background.feature.${feature.key}`)} hint={hint(feature)} stack>
              <Select
                value={feature.choice ? modelKey(feature.choice) : AUTO}
                disabled={saving === feature.key}
                onValueChange={(next) => next && void change(feature, next)}
              >
                <SelectTrigger className="w-full sm:w-56" aria-label={t(`background.feature.${feature.key}`)}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={AUTO}>{t("background.auto")}</SelectItem>
                  {groupBySource(feature.options).map(([source, models]) => (
                    <SelectGroup key={source}>
                      <SelectLabel>{source}</SelectLabel>
                      {models.map((model) => (
                        <SelectItem key={modelKey(model)} value={modelKey(model)}>
                          {model.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            </Row>
          ))}
        </Rows>
      )}
    </Section>
  )
}
