import { useState } from "react"
import { Cpu, Plus, Users } from "lucide-react"

import { EmployeeAvatar } from "@/components/layout/EmployeeAvatar"
import { Section } from "@/components/layout/Section"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Switch } from "@/components/ui/switch"
import { MCP_ALL, MCP_PREFIX, updateEmployee, type Employee, type Skill } from "@/lib/employees"
import { getLocalizedText } from "@/lib/i18n-core"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"
import { cn } from "@/lib/utils"

interface Props {
  employees: Employee[]
  skills: Skill[]
  onOpen: (employee: Employee) => void
  onCreate: () => void
  onChanged: (employee: Employee) => void
}

export const EmployeeList = ({ employees, skills, onOpen, onCreate, onChanged }: Props) => {
  const { t, lang } = useI18n()
  const { showError } = useFeedback()
  const [switching, setSwitching] = useState<number[]>([])

  const switchStatus = async (employee: Employee, enabled: boolean) => {
    setSwitching((ids) => [...ids, employee.userid])
    try {
      onChanged(await updateEmployee(employee.userid, { status: enabled ? 1 : 0 }))
    } catch (error) {
      showError(error, t("common.saveFailed"))
    } finally {
      setSwitching((ids) => ids.filter((id) => id !== employee.userid))
    }
  }

  const modelSummary = ({ current_model: current, model }: Employee) => {
    if (!current) return t("employees.noModel")
    const name = current.type === "dooai" ? "Doo AI" : current.label
    if (model.range === "all") return `${name} · ${t("employees.rangeAll")}`
    const others = model.range.filter((item) => item.type !== current.type || item.name !== current.name).length
    const range = others ? t("employees.rangeSome", { count: others + 1 }) : t("employees.rangeNone")
    return `${name} · ${range}`
  }

  const skillNames = (employee: Employee) => {
    const all = employee.skills.includes(MCP_ALL)
    const names = skills
      .filter((skill) =>
        skill.key.startsWith(MCP_PREFIX) ? !all && employee.skills.includes(skill.key) : employee.skills.includes(skill.key),
      )
      .map((skill) => getLocalizedText(skill.name, lang))
    return all && skills.some((skill) => skill.key.startsWith(MCP_PREFIX)) ? [...names, t("employee.allTools")] : names
  }

  return (
    <Section
      // 宽屏「新建员工」在页签行右边（AdminHome 的 toolbar），这里的标题行只在窄屏显示
      headerClassName="md:hidden"
      title={t("employees.count", { count: employees.length })}
      action={
        <Button type="button" onClick={onCreate}>
          <Plus />
          {t("employees.create")}
        </Button>
      }
    >
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 lg:grid-cols-3">
        {employees.map((employee) => (
          <article
            key={employee.userid}
            className="relative flex min-w-0 flex-col gap-3 rounded-md bg-block p-4 transition-colors hover:bg-fill"
          >
            <div className="flex items-center gap-3">
              <EmployeeAvatar src={employee.avatar} className={cn(!employee.status && "opacity-50")} />
              <div className="min-w-0 flex-1">
                {/* 标题按钮铺满整张卡，开关浮在它上面 */}
                <button
                  type="button"
                  className="block max-w-full truncate text-left text-base font-medium outline-none after:absolute after:inset-0 after:rounded-md focus-visible:after:ring-1 focus-visible:after:ring-field-focus"
                  onClick={() => onOpen(employee)}
                >
                  {employee.name}
                </button>
                <div className="mt-1 flex flex-wrap gap-1">
                  {employee.preset === "assistant" && <Badge>{t("employees.badgeDefault")}</Badge>}
                  {(employee.preset === "project" || employee.preset === "researcher") && <Badge>{t("employees.badgePreset")}</Badge>}
                  {!employee.status && <Badge variant="secondary">{t("employees.disabled")}</Badge>}
                </div>
              </div>
              <div className="relative z-10" title={t("employees.switchLabel", { name: employee.name })}>
                <Switch
                  aria-label={t("employees.switchLabel", { name: employee.name })}
                  checked={employee.status === 1}
                  disabled={employee.preset === "assistant" || switching.includes(employee.userid)}
                  onCheckedChange={(enabled) => void switchStatus(employee, enabled)}
                />
              </div>
            </div>
            <p className="line-clamp-2 min-h-10 break-words text-sm text-text-2">{employee.intro}</p>
            <div className="flex flex-wrap gap-1.5">
              {skillNames(employee).map((name) => (
                <Badge key={name} variant="secondary" className="font-normal">
                  {name}
                </Badge>
              ))}
            </div>
            <div className="mt-auto flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-3">
              <span className="flex min-w-0 items-center gap-1.5">
                <Cpu className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{modelSummary(employee)}</span>
              </span>
              <span className="flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5" />
                {t(employee.scope.users.type === "all" ? "employees.everyone" : "employees.someone")}
              </span>
            </div>
          </article>
        ))}
        <button
          type="button"
          className="flex min-h-40 flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-fill-strong p-4 text-sm transition-colors hover:bg-fill-hover"
          onClick={onCreate}
        >
          <Plus className="h-5 w-5 text-text-2" />
          {t("employees.create")}
          <span className="text-xs text-text-3">{t("employees.createHint")}</span>
        </button>
      </div>
    </Section>
  )
}
