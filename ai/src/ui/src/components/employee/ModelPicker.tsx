import { ModelChecklist } from "@/components/layout/ModelChecklist"
import { Row, Rows } from "@/components/layout/Section"
import { Segmented } from "@/components/layout/Segmented"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { sourceName, type SourceType } from "@/data/sources"
import { findModel, modelKey, type Employee, type EnabledModel, type ModelRef } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"

interface Props {
  value: Employee["model"]
  models: EnabledModel[]
  onChange: (value: Employee["model"]) => void
}

export const ModelPicker = ({ value, models, onChange }: Props) => {
  const { t, lang } = useI18n()

  const options: { model: ModelRef; label: string }[] = []
  const sources = new Set<SourceType>()
  for (const model of models) {
    if (!sources.has(model.type)) {
      sources.add(model.type)
      options.push({
        model: { type: model.type, name: "" },
        label: t("employee.sourceDefault", { source: model.source, model: model.label }),
      })
    }
    options.push({ model, label: `${model.source} · ${model.label}` })
  }
  const selected = modelKey(value.default)
  if (!options.some((option) => modelKey(option.model) === selected)) {
    options.unshift({
      model: value.default,
      label: [sourceName(value.default.type, lang), value.default.name, t("employee.unavailable")]
        .filter(Boolean)
        .join(" · "),
    })
  }

  const current = findModel(value.default, models)
  const range = value.range

  const selectDefault = (key: string) => {
    const option = options.find((item) => modelKey(item.model) === key)
    if (option) onChange({ ...value, default: { type: option.model.type, name: option.model.name } })
  }

  const toggle = ({ type, name }: EnabledModel, checked: boolean) => {
    if (range === "all") return
    const rest = range.filter((item) => item.type !== type || item.name !== name)
    onChange({ ...value, range: checked ? [...rest, { type, name }] : rest })
  }

  return (
    <Rows>
      <Row
        stack
        title={t("employee.defaultModel")}
        hint={!models.length ? t("employee.noModels") : !current ? t("employee.unavailableHint") : undefined}
      >
        <Select value={selected} onValueChange={selectDefault}>
          <SelectTrigger className="w-full min-w-0 sm:w-80">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {options.map(({ model, label }) => (
              <SelectItem key={modelKey(model)} value={modelKey(model)}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <Row stack title={t("employee.range")} hint={range === "all" ? t("employee.rangeAll", { count: models.length }) : undefined}>
        <Segmented
          value={range === "all" ? "all" : "custom"}
          options={[
            { value: "all", label: t("mcp.allModels") },
            { value: "custom", label: t("employee.rangeCustom") },
          ]}
          onChange={(next) =>
            onChange({
              ...value,
              range: next === "all" ? "all" : current ? [{ type: current.type, name: current.name }] : [],
            })
          }
        />
      </Row>
      {range !== "all" && (
        <div className="py-3">
          <ModelChecklist
            models={models}
            isChecked={(model) => range.some((item) => item.type === model.type && item.name === model.name)}
            isLocked={(model) => model === current}
            onToggle={toggle}
          />
        </div>
      )}
    </Rows>
  )
}
