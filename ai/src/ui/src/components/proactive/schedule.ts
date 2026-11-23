import type { Translate } from "@/lib/i18n-core"
import type { BuiltinSchedule, Schedule } from "@/lib/proactive"

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const

/** 每天 09:00、工作日 10:00 16:00、周一 周三 09:30 */
export const scheduleLabel = (schedule: Schedule | BuiltinSchedule, t: Translate) => {
  const time = [schedule.time].flat().join(" ")
  if (schedule.repeat === "daily") return `${t("proactive.repeatDaily")} ${time}`
  if (schedule.repeat === "workday") return `${t("proactive.repeatWorkday")} ${time}`
  const days = schedule.days.filter((day) => day >= 1 && day <= 7).map((day) => t(`proactive.weekdays.${WEEKDAYS[day - 1]}`))
  return [...days, time].join(" ")
}
