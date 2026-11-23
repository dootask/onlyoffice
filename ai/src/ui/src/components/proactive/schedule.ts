import type { Translate } from "@/lib/i18n-core"
import type { Schedule } from "@/lib/proactive"

export const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const

/** 每天 09:00、工作日 18:00、周一 周三 09:30 */
export const scheduleLabel = (schedule: Schedule, t: Translate) => {
  if (schedule.repeat === "daily") return `${t("proactive.repeatDaily")} ${schedule.time}`
  if (schedule.repeat === "workday") return `${t("proactive.repeatWorkday")} ${schedule.time}`
  const days = schedule.days.filter((day) => day >= 1 && day <= 7).map((day) => t(`proactive.weekdays.${WEEKDAYS[day - 1]}`))
  return [...days, schedule.time].join(" ")
}
