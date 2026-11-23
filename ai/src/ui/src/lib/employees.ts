import { request } from "@dootask/tools"

import type { SourceType } from "@/data/sources"
import { pluginData } from "./dootask"
import type { LocalizedText } from "./i18n-core"

export interface ModelRef {
  type: SourceType
  /** 空 = 跟随来源的默认模型 */
  name: string
}

export interface EnabledModel extends ModelRef {
  label: string
  source: string
}

export type EmployeePreset = "" | "assistant" | "project" | "researcher"

export type EmployeeUsers = { type: "all" } | { type: "custom"; departments: number[]; userids: number[] }

/** 上限例外：这些部门或成员另设上限，0 为不限；同时命中多条取最宽松的 */
export interface RunLimitRule {
  departments: number[]
  userids: number[]
  limit: number
}

export interface Employee {
  userid: number
  name: string
  avatar: string
  preset: EmployeePreset
  intro: string
  skills: string[]
  model: { default: ModelRef; range: "all" | ModelRef[] }
  current_model: EnabledModel | null
  /** project：能被项目负责人放进项目（项目设置里选）；task：能被指派任务（任务详情里交给它） */
  scope: { users: EmployeeUsers; mention: boolean; project: boolean; task: boolean }
  run_limit: number
  run_limit_rules: RunLimitRule[]
  instructions: string
  status: 0 | 1
}

/** 新建和修改时提交的字段 */
export type EmployeeDraft = Pick<
  Employee,
  "name" | "avatar" | "intro" | "skills" | "model" | "scope" | "run_limit" | "run_limit_rules" | "instructions"
>

export interface MemberEmployee {
  userid: number
  name: string
  avatar: string
  preset: EmployeePreset
  intro: string
  /** 今天的上限和剩余，limit 为 0 表示不限 */
  today: { limit: number; left: number }
}

export interface Skill {
  key: string
  name: LocalizedText
  description: LocalizedText
}

export interface Department {
  id: number
  name: string
  parent_id: number
}

export const MCP_PREFIX = "mcp:"
export const MCP_ALL = "mcp:*"

export const loadEmployees = () =>
  request<{ employees: Employee[]; models: EnabledModel[] }>("employee/lists")

export const loadAvailableEmployees = () => request<MemberEmployee[]>("employee/available")

export const createEmployee = (data: EmployeeDraft & { preset: EmployeePreset }) =>
  request<Employee>("employee/create", { method: "POST", data: { ...data } })

export const updateEmployee = (userid: number, data: Partial<EmployeeDraft & { status: 0 | 1 }>) =>
  request<Employee>("employee/update", { method: "POST", data: { ...data, userid } })

export const loadSkills = () => pluginData<Skill[]>("/ai/skills")

/** 输入框里的每天次数：只留数字，0 为不限 */
export const parseLimit = (text: string) => Math.min(100000, Number(text.replace(/\D/g, "")))

export const loadDepartments = () => request<Department[]>("users/department/list")

const readDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })

/** 走主程序的图片上传，裁成正方形，返回地址 */
export const uploadAvatar = async (file: File): Promise<string> => {
  const { url } = await request<{ url: string }>("system/imgupload", {
    method: "POST",
    data: { image64: await readDataUrl(file), width: 512, height: 512, whcut: "cover" },
  })
  return url
}

export const modelKey = (model: ModelRef) => `${model.type}/${model.name}`

/** name 为空时是该来源排第一的模型（主程序把来源的默认模型排在最前） */
export const findModel = (wanted: ModelRef, models: EnabledModel[]) =>
  models.find((model) => model.type === wanted.type && (!wanted.name || model.name === wanted.name))

export type BackgroundFeatureKey = "translate" | "text" | "voice"

export interface BackgroundFeature {
  key: BackgroundFeatureKey
  /** 管理员指定的模型，null 为自动 */
  choice: ModelRef | null
  /** 本次实际会用的；没有能用的来源时为 null */
  current: EnabledModel | null
  options: EnabledModel[]
}

export const loadBackgroundModels = () => request<{ features: BackgroundFeature[] }>("employee/background")

export const saveBackgroundModel = (key: BackgroundFeatureKey, choice: ModelRef | null) =>
  request<{ features: BackgroundFeature[] }>("employee/background/save", { method: "POST", data: { [key]: choice } })
