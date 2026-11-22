export type ThinkingEffort = "off" | "low" | "medium" | "high"

export const THINKING_EFFORTS: ThinkingEffort[] = ["off", "low", "medium", "high"]

const normalizeThinking = (value: unknown): ThinkingEffort =>
  THINKING_EFFORTS.includes(value as ThinkingEffort) ? (value as ThinkingEffort) : "off"

export interface ModelItem {
  id: string
  name: string
  thinking: ThinkingEffort
  // 隐藏模型：仍保存在列表中，但 DooTask 核心展示给终端用户时会跳过（不删除、便于随时恢复）
  hidden?: boolean
}

export interface ModelOption {
  value: string
  label: string
  thinking: ThinkingEffort
  hidden: boolean
}

const mapModelArray = (items: Partial<ModelItem>[]): ModelOption[] =>
  items
    .filter((item) => item && item.id)
    .map((item) => ({
      value: String(item.id),
      label: item.name || String(item.id),
      thinking: normalizeThinking(item.thinking),
      hidden: Boolean(item.hidden),
    }))

// 统一序列化模型列表为存储用 JSON（收敛所有写入点，确保 hidden 标记不被丢弃）。
// 仅在隐藏时写出 hidden:true，可见项不带该字段，保持与旧数据一致、体积最小。
export const serializeModels = (
  models: Array<{ value: string; label?: string; thinking?: unknown; hidden?: boolean }>,
): string => {
  const items = models
    .map((m) => ({
      id: (m.value ?? "").trim(),
      name: (m.label ?? "").trim(),
      thinking: normalizeThinking(m.thinking),
      hidden: Boolean(m.hidden),
    }))
    .filter((m) => m.id)
    .map((m) => {
      const item: { id: string; name: string; thinking: ThinkingEffort; hidden?: boolean } = {
        id: m.id,
        name: m.name || m.id,
        thinking: m.thinking,
      }
      if (m.hidden) item.hidden = true
      return item
    })
  return items.length ? JSON.stringify(items) : ""
}

export const parseModelNames = (raw: string | ModelItem[] | undefined | null): ModelOption[] => {
  if (!raw) return []

  // 已经是数组格式（新的 JSON 格式）
  if (Array.isArray(raw)) {
    return mapModelArray(raw)
  }

  // 字符串形式的 JSON 数组
  const trimmed = raw.trim()
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed)
      if (Array.isArray(parsed)) {
        return mapModelArray(parsed)
      }
    } catch {
      // 解析失败则回退到旧字符串解析
    }
  }

  // 兼容旧的字符串格式 "id | name"
  return raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [value, label] = line.split("|").map((item) => item.trim())
      return {
        value,
        label: label || value,
        thinking: "off" as ThinkingEffort,
        hidden: false,
      }
    })
    .filter((item) => item.value)
}
