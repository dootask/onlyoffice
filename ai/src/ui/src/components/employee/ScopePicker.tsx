import { useEffect, useState } from "react"
import { fetchUsers, selectUsers } from "@dootask/tools"

import { LoadState } from "@/components/layout/LoadState"
import { Row } from "@/components/layout/Section"
import { Segmented } from "@/components/layout/Segmented"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { loadDepartments, type Department, type EmployeeUsers } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"
import { useResource } from "@/lib/use-resource"

export type CustomUsers = Extract<EmployeeUsers, { type: "custom" }>

/** 按上下级排平，带上层级和所有上级 */
const flatten = (departments: Department[]) => {
  const ids = new Set(departments.map((department) => department.id))
  const visit = (parent: number, parents: number[]): (Department & { parents: number[] })[] =>
    departments
      .filter((department) => (ids.has(department.parent_id) ? department.parent_id : 0) === parent)
      .filter((department) => !parents.includes(department.id))
      .flatMap((department) => [{ ...department, parents }, ...visit(department.id, [...parents, department.id])])
  return visit(0, [])
}

export const CustomScope = ({ value, onChange }: { value: CustomUsers; onChange: (value: CustomUsers) => void }) => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const departments = useResource(loadDepartments)
  const [names, setNames] = useState<Map<number, string>>(new Map())

  useEffect(() => {
    if (!value.userids.length) return
    let cancelled = false
    fetchUsers(value.userids)
      .then((users) => {
        if (!cancelled) setNames(new Map(users.map((user) => [user.userid, user.nickname])))
      })
      .catch((error) => console.error("Failed to load members", error))
    return () => {
      cancelled = true
    }
  }, [value.userids])

  const pick = async () => {
    try {
      const { users } = await selectUsers({
        selected: value.userids,
        includeBots: false,
        title: t("employee.pickMembers"),
      })
      onChange({ ...value, userids: users })
    } catch (error) {
      if ((error as { code?: string }).code !== "cancelled") showError(error, t("common.error"))
    }
  }

  const toggle = (id: number, checked: boolean) => {
    const rest = value.departments.filter((item) => item !== id)
    onChange({ ...value, departments: checked ? [...rest, id] : rest })
  }

  return (
    <>
      <div className="space-y-2.5 py-3">
        <div className="text-sm">{t("employee.departments")}</div>
        <p className="text-xs text-text-2">{t("employee.departmentsHint")}</p>
        {!departments.data ? (
          <LoadState error={departments.error} onRetry={departments.reload} />
        ) : departments.data.length ? (
          flatten(departments.data).map(({ id, name, parents }) => {
            const inherited = parents.some((parent) => value.departments.includes(parent))
            return (
              <div key={id} style={{ paddingLeft: parents.length * 20 }}>
                <Checkbox
                  checked={inherited || value.departments.includes(id)}
                  disabled={inherited}
                  onCheckedChange={(checked) => toggle(id, checked)}
                >
                  {name}
                </Checkbox>
              </div>
            )
          })
        ) : (
          <p className="text-xs text-text-3">{t("employee.departmentsEmpty")}</p>
        )}
      </div>
      <Row
        stack
        title={t("employee.members")}
        hint={value.userids.map((id) => names.get(id) ?? `#${id}`).join(" · ")}
      >
        <Button type="button" variant="secondary" size="sm" onClick={() => void pick()}>
          {t("employee.pickMembers")}
        </Button>
      </Row>
    </>
  )
}

export const ScopePicker = ({
  value,
  onChange,
}: {
  value: EmployeeUsers
  onChange: (value: EmployeeUsers) => void
}) => {
  const { t } = useI18n()
  return (
    <>
      <Row stack title={t("employee.users")}>
        <Segmented
          value={value.type}
          options={[
            { value: "all", label: t("employee.usersAll") },
            { value: "custom", label: t("employee.usersCustom") },
          ]}
          onChange={(type) => onChange(type === "all" ? { type } : { type, departments: [], userids: [] })}
        />
      </Row>
      {value.type === "custom" && <CustomScope value={value} onChange={onChange} />}
    </>
  )
}
