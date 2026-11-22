import { Checkbox } from "@/components/ui/checkbox"
import { modelKey, type EnabledModel } from "@/lib/employees"

interface Props {
  models: EnabledModel[]
  isChecked: (model: EnabledModel) => boolean
  /** 总在范围内、不能取消的模型 */
  isLocked?: (model: EnabledModel) => boolean
  onToggle: (model: EnabledModel, checked: boolean) => void
}

/** 按来源分组勾选已启用的模型 */
export const ModelChecklist = ({ models, isChecked, isLocked, onToggle }: Props) => {
  const groups = new Map<string, EnabledModel[]>()
  models.forEach((model) => groups.set(model.type, [...(groups.get(model.type) ?? []), model]))

  return (
    <div className="space-y-4">
      {[...groups].map(([type, items]) => (
        <div key={type}>
          <div className="mb-2 text-xs text-text-3">{items[0].source}</div>
          <div className="grid grid-cols-1 gap-x-6 gap-y-2.5 sm:grid-cols-2">
            {items.map((model) => (
              <Checkbox
                key={modelKey(model)}
                checked={isChecked(model) || isLocked?.(model)}
                disabled={isLocked?.(model)}
                onCheckedChange={(checked) => onToggle(model, checked)}
              >
                <span className="break-all">{model.label}</span>
              </Checkbox>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
