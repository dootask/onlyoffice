import { ModelChecklist } from "@/components/layout/ModelChecklist"
import { Row, Rows } from "@/components/layout/Section"
import { Segmented } from "@/components/layout/Segmented"
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select"
import { sourceName } from "@/data/sources"
import { findModel, groupBySource, modelKey, type Employee, type EnabledModel, type ModelRef } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"

interface Props {
  value: Employee["model"]
  models: EnabledModel[]
  onChange: (value: Employee["model"]) => void
}

export const ModelPicker = ({ value, models, onChange }: Props) => {
  const { t, lang } = useI18n()

  // 按来源分组，每组先是「跟随默认」（name 为空，跟着来源的默认模型走），再是各个模型
  const groups = groupBySource(models).map(([source, items]) => ({
    source,
    options: [
      { model: { type: items[0].type, name: "" } as ModelRef, label: t("employee.sourceDefault", { model: items[0].label }) },
      ...items.map((model) => ({ model: model as ModelRef, label: model.label })),
    ],
  }))
  const selected = modelKey(value.default)
  // 选中的已不在可选范围（来源关了或模型删了）：单独一组放最前，标「不可用」
  if (!groups.some((group) => group.options.some((option) => modelKey(option.model) === selected))) {
    groups.unshift({
      source: sourceName(value.default.type, lang),
      options: [
        {
          model: value.default,
          label: t("employee.unavailableModel", { model: value.default.name || t("employee.sourceDefaultShort") }),
        },
      ],
    })
  }
  const options = groups.flatMap((group) => group.options)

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
            {groups.map(({ source, options: items }) => (
              <SelectGroup key={source}>
                <SelectLabel>{source}</SelectLabel>
                {items.map(({ model, label }) => (
                  <SelectItem key={modelKey(model)} value={modelKey(model)}>
                    {label}
                  </SelectItem>
                ))}
              </SelectGroup>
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
