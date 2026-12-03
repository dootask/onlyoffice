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
 * 将网关返回的对话模型与本地 Doo AI 列表全量对齐（与插件后端 helper/dooai_sync.py 的 merge_models 一致）：
 * - 网关返回空列表时不做任何改动，防止网络/接口异常误删本地配置
 * - 已有模型保留本地顺序、思考档位与隐藏状态；显示名仅在未自定义（等于 id）时补齐网关友好名
 * - 网关新增的模型按网关顺序追加到末尾；网关已下架/无权访问的模型自动移除
 * - 默认模型失效或指向隐藏项时自动切到第一个可见模型
 * 返回要保存的键，没有变化时为空对象。
 */
export const dooaiModelUpdates = (settings: Settings, fetched: ModelOption[]): Settings => {
  const fetchedList: ModelOption[] = []
  const fetchedById = new Map<string, ModelOption>()
  for (const model of fetched) {
    const id = model.value.trim()
    if (!id || fetchedById.has(id)) continue
    const normalized: ModelOption = {
      value: id,
      label: model.label.trim() || id,
      thinking: model.thinking,
      hidden: false,
    }
    fetchedList.push(normalized)
    fetchedById.set(id, normalized)
  }
  if (!fetchedList.length) return {}

  const current = parseModelNames(settings.dooai_models)
  const merged: ModelOption[] = []
  const keptIds = new Set<string>()
  for (const model of current) {
    const remote = fetchedById.get(model.value)
    if (!remote || keptIds.has(model.value)) continue
    keptIds.add(model.value)
    const label =
      (!model.label || model.label === model.value) && remote.label !== model.value ? remote.label : model.label
    merged.push({ ...model, label })
  }
  for (const model of fetchedList) {
    if (!keptIds.has(model.value)) merged.push(model)
  }

  const nextSerialized = serializeModels(merged)
  const updates: Settings = nextSerialized !== serializeModels(current) ? { dooai_models: nextSerialized } : {}

  const selected = (settings.dooai_model ?? "").trim()
  const visible = merged.filter((model) => !model.hidden)
  const validTargets = visible.length ? visible : merged
  if (validTargets.length && !validTargets.some((model) => model.value === selected)) {
    updates.dooai_model = validTargets[0].value
  }
  return updates
}
