import { fetchUsers } from "@dootask/tools"

import { pluginData } from "./dootask"

export interface UsageSummary {
  days: number
  runs: number
  members: number
  employees: { userid: number; runs: number }[]
  users: { userid: number; runs: number }[]
}

export const loadUsage = async () => {
  const summary = await pluginData<UsageSummary>("/ai/usage")
  const ids = [...new Set([...summary.employees, ...summary.users].map((row) => row.userid).filter(Boolean))]
  // 名字取不到不影响看数字，退回显示 ID
  const users = ids.length ? await fetchUsers(ids).catch(() => []) : []
  return { summary, names: new Map(users.map((user) => [user.userid, user.nickname])) }
}
