import { request } from "@dootask/tools"

/** 主程序 api/proactive/*：AI 助手到点私聊发的简报、汇报草稿、跟进、自定义事项 */

export type Repeat = "daily" | "workday" | "weekly"

export interface Schedule {
  repeat: Repeat
  /** weekly 时的星期，1（周一）–7（周日） */
  days: number[]
  /** HH:mm */
  time: string
}

export type BuiltinKey = "morning_brief" | "day_wrap" | "weekly_draft" | "followup"

/** 内置项可以一天到点多次（跟进：10:00、16:00） */
export type BuiltinSchedule = Omit<Schedule, "time"> & { time: string | string[] }

export interface Builtin {
  key: BuiltinKey
  enabled: boolean
  schedule: BuiltinSchedule
}

export interface Custom {
  id: number
  title: string
  prompt: string
  schedule: Schedule
  enabled: boolean
}

export interface ProactiveState {
  /** 管理员总开关 */
  enabled: boolean
  paused: boolean
  builtins: Builtin[]
  customs: Custom[]
  custom_limit: number
}

export type RunStatus = "sent" | "empty" | "skipped" | "failed"

export interface Run {
  id: number
  key: BuiltinKey | "custom"
  title: string
  /** 到点时刻 Y-m-d H:i */
  slot: string
  status: RunStatus
  reason: string
  degraded: boolean
  msg_id: number
  dialog_id: number
  headline: string
}

export interface ProactiveSetting {
  enabled: boolean
  daily_limit: number
}

export type CustomDraft = Omit<Custom, "id"> & { id?: number }

export const loadProactive = () => request<ProactiveState>("proactive/settings")

/** key：内置项、all（暂停全部，enabled=false 为暂停）或自定义项的 id */
export const toggleProactive = (key: string, enabled: boolean) =>
  request<ProactiveState>("proactive/toggle", { method: "POST", data: { key, enabled: enabled ? 1 : 0 } })

export const saveCustom = (draft: CustomDraft) =>
  request<Custom>("proactive/custom/save", { method: "POST", data: { ...draft, enabled: draft.enabled ? 1 : 0 } })

export const deleteCustom = (id: number) => request<unknown>("proactive/custom/delete", { method: "POST", data: { id } })

export const loadRuns = (page: number) => request<{ data: Run[]; next: boolean }>("proactive/runs", { data: { page } })

export const loadProactiveSetting = () => request<ProactiveSetting>("proactive/setting")

export const saveProactiveSetting = (data: Partial<ProactiveSetting>) =>
  request<ProactiveSetting>("proactive/setting/save", {
    method: "POST",
    data: { ...data, ...(data.enabled === undefined ? {} : { enabled: data.enabled ? 1 : 0 }) },
  })
