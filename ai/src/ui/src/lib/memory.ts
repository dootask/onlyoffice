import { request } from "@dootask/tools"

/** 主程序 api/memory/*：AI 记下的偏好 / 事实和我的关注，只有本人能看，所有员工共用 */

export interface Memory {
  id: number
  content: string
  /** 记下它的员工；员工已删除时为 null */
  employee: { userid: number; nickname: string } | null
  created_at: string
}

export interface FocusProject {
  id: number
  name: string
}

export interface Focus {
  projects: FocusProject[]
  users: { userid: number; nickname: string }[]
  /** 本周目标，下周一自动清空 */
  goals: string[]
  /** 可选的项目：我参与的、没归档的 */
  options: { projects: FocusProject[] }
  limits: { projects: number; users: number; goals: number; goal_max: number }
}

export interface MemoryState {
  memories: Memory[]
  memory_limit: number
  focus: Focus
}

export interface FocusDraft {
  projects: number[]
  users: number[]
  goals: string[]
}

export const loadMemory = () => request<MemoryState>("memory/lists")

export const deleteMemory = (id: number) => request<unknown>("memory/delete", { method: "POST", data: { id } })

export const clearMemory = () => request<unknown>("memory/clear", { method: "POST" })

export const saveFocus = (draft: FocusDraft) => request<Focus>("memory/focus", { method: "POST", data: draft })
