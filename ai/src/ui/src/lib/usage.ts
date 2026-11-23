import { fetchUsers, request } from "@dootask/tools"

export type UsageDays = 7 | 30

export interface UsageCount {
  runs: number
  tokens: number
}

export interface UsageSummary extends UsageCount {
  days: UsageDays
  members: number
  trend: (UsageCount & { date: string })[]
  features: (UsageCount & { feature: string })[]
  employees: (UsageCount & { userid: number })[]
  users: (UsageCount & { userid: number })[]
  /** 用到上限被拒的人，按成员 + 员工分行 */
  limited: {
    userid: number
    employee: number
    times: number
    days: number
    last_date: string
  }[]
}

export const loadUsage = async (days: UsageDays) => {
  const summary = await request<UsageSummary>("employee/usage", {
    data: { days },
  })
  const ids = [
    ...new Set(
      [...summary.employees, ...summary.users, ...summary.limited]
        .flatMap((row) => ("employee" in row ? [row.userid, row.employee] : [row.userid]))
        .filter(Boolean),
    ),
  ]
  // 名字取不到不影响看数字，退回显示 ID
  const users = ids.length ? await fetchUsers(ids).catch(() => []) : []
  return {
    summary,
    names: new Map(users.map((user) => [user.userid, user.nickname])),
  }
}
