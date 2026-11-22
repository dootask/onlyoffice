import { request } from "@dootask/tools"

import type { SourceType } from "@/data/sources"
import { pluginData } from "./dootask"
import { parseModelNames, serializeModels, THINKING_EFFORTS, type ModelOption, type ThinkingEffort } from "./models"

/** aibotSetting：键都带来源前缀，如 openai_key、openai_models */
export type Settings = Record<string, string>

export const loadSettings = () =>
  request<Settings>("system/setting/aibot", { data: { type: "get" } })

/** 主程序是合并保存，只覆盖传入的键；返回该来源保存后的全部值 */
export const saveSettings = (type: SourceType, values: Settings) =>
  request<Settings>("system/setting/aibot", { method: "POST", data: { ...values, type: "save", filter: type } })

export const settingsOf = (settings: Settings, type: SourceType): Settings =>
  Object.fromEntries(Object.entries(settings).filter(([key]) => key.startsWith(`${type}_`)))

export type MissingForFetch = "login" | "baseUrl" | "key" | null

export const missingForFetch = (type: SourceType, settings: Settings): MissingForFetch => {
  const key = settings[`${type}_key`]
  const baseUrl = settings[`${type}_base_url`]
  if (type === "dooai") return key && baseUrl ? null : "login"
  if (type === "ollama") return baseUrl ? null : "baseUrl"
  return key ? null : "key"
}

export const fetchModels = async (type: SourceType, settings: Settings): Promise<ModelOption[]> => {
  const params = new URLSearchParams({ type })
  // 官方网关不走代理
  for (const field of type === "dooai" ? ["base_url", "key"] : ["base_url", "key", "agency"]) {
    const value = settings[`${type}_${field}`]
    if (value) params.set(field, value)
  }
  const { models } = await pluginData<{ models?: ({ id: string; name?: string; thinking?: string } | string)[] }>(
    `/ai/models/list?${params}`,
  )
  return (models ?? [])
    .map((model) => (typeof model === "string" ? { id: model, name: model, thinking: "off" } : model))
    .map((model) => ({
      value: model.id,
      label: model.name || model.id,
      thinking: THINKING_EFFORTS.includes(model.thinking as ThinkingEffort) ? (model.thinking as ThinkingEffort) : "off",
      hidden: false,
    }))
}

/**
 * 把网关新增的模型并进 Doo AI 的列表：只增不删，已有项保留名称、档位、隐藏标记。
 * 返回要保存的键，没有变化时为空对象。
 */
export const dooaiModelUpdates = (settings: Settings, fetched: ModelOption[]): Settings => {
  const current = parseModelNames(settings.dooai_models)
  const byId = new Map(current.map((model) => [model.value, model]))
  const fetchedIds = new Set(fetched.map((model) => model.value))
  const hasNew = fetched.some((model) => !byId.has(model.value))
  const merged = hasNew
    ? [
        ...fetched.map((model) => byId.get(model.value) ?? model),
        ...current.filter((model) => !fetchedIds.has(model.value)),
      ]
    : current
  const updates: Settings = hasNew ? { dooai_models: serializeModels(merged) } : {}

  const selected = (settings.dooai_model ?? "").trim()
  if (merged.length && !merged.some((model) => model.value === selected)) {
    updates.dooai_model = (merged.find((model) => !model.hidden) ?? merged[0]).value
  }
  return updates
}
