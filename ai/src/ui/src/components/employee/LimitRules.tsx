import { useEffect, useState } from "react"
import { Plus } from "lucide-react"
import { fetchUsers, toast } from "@dootask/tools"

import { CustomScope, type CustomUsers } from "./ScopePicker"
import { Row, Rows } from "@/components/layout/Section"
import { SheetBar } from "@/components/layout/SheetBar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader } from "@/components/ui/sheet"
import { useBackLayer } from "@/lib/back-stack"
import { loadDepartments, parseLimit, type RunLimitRule } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"
import { useResource } from "@/lib/use-resource"

/** 一条例外：选部门或成员，另设上限（空为不限）；改动随员工一起保存 */
const RuleSheet = ({
  rule,
  onSave,
  onRemove,
  onClose,
}: {
  /** null = 新增 */
  rule: RunLimitRule | null
  onSave: (rule: RunLimitRule) => void
  onRemove: () => void
  onClose: () => void
}) => {
  const { t } = useI18n()
  const { confirmDiscard } = useFeedback()
  const [initial] = useState<RunLimitRule>(() => rule ?? { departments: [], userids: [], limit: 0 })
  const [draft, setDraft] = useState(initial)
  const changed = JSON.stringify(draft) !== JSON.stringify(initial)

  const close = async () => {
    if (changed && !(await confirmDiscard())) return
    onClose()
  }
  useBackLayer(true, () => void close())

  const save = () => {
    if (!draft.departments.length && !draft.userids.length) {
      void toast.warning(t("employee.limitRuleRequired"))
      return
    }
    onSave(draft)
  }

  const targets: CustomUsers = {
    type: "custom",
    departments: draft.departments,
    userids: draft.userids,
  }

  return (
    <Sheet open onOpenChange={(next) => !next && void close()}>
      <SheetContent
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <SheetHeader>
          <SheetBar title={t(rule ? "employee.limitRuleEdit" : "employee.limitRuleAdd")} onClose={() => void close()} />
          <SheetDescription>{t("employee.limitRulesHint")}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-drawer pb-6 pt-2">
          <div className="space-y-2">
            <Label htmlFor="limit-rule-limit">{t("employee.runLimit")}</Label>
            <Input
              id="limit-rule-limit"
              className="w-36"
              inputMode="numeric"
              value={draft.limit || ""}
              placeholder={t("employee.runLimitPlaceholder")}
              onChange={(event) => setDraft({ ...draft, limit: parseLimit(event.target.value) })}
            />
          </div>
          <Rows>
            <CustomScope
              value={targets}
              onChange={({ departments, userids }) => setDraft({ ...draft, departments, userids })}
            />
          </Rows>
        </div>
        <SheetFooter>
          {rule ? (
            <Button type="button" variant="destructive" onClick={onRemove}>
              {t("employee.limitRuleRemove")}
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" disabled={!changed} onClick={save}>
            {t("common.confirm")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

/** 每人上限的例外名单，放在「每人每天上限」下面 */
export const LimitRules = ({
  value,
  onChange,
}: {
  value: RunLimitRule[]
  onChange: (value: RunLimitRule[]) => void
}) => {
  const { t } = useI18n()
  const departments = useResource(loadDepartments)
  const [names, setNames] = useState<Map<number, string>>(new Map())
  const [editing, setEditing] = useState<number | "new" | null>(null)

  const userids = [...new Set(value.flatMap((rule) => rule.userids))]
  const key = userids.join(",")
  useEffect(() => {
    if (!key) return
    let cancelled = false
    fetchUsers(key.split(",").map(Number))
      .then((users) => {
        if (!cancelled) setNames(new Map(users.map((user) => [user.userid, user.nickname])))
      })
      .catch((error) => console.error("Failed to load members", error))
    return () => {
      cancelled = true
    }
  }, [key])

  const departmentName = (id: number) => departments.data?.find((item) => item.id === id)?.name ?? `#${id}`
  const summary = (rule: RunLimitRule) =>
    [...rule.departments.map(departmentName), ...rule.userids.map((id) => names.get(id) ?? `#${id}`)].join("、")

  const rule = typeof editing === "number" ? value[editing] : null

  return (
    <>
      <Row title={t("employee.limitRules")} hint={t("employee.limitRulesHint")}>
        <Button type="button" variant="secondary" size="sm" onClick={() => setEditing("new")}>
          <Plus />
          {t("employee.limitRuleAdd")}
        </Button>
      </Row>
      {value.map((item, index) => (
        <Row key={index} title={summary(item)} hint={t("employee.limitRuleException")}>
          <span className="text-sm tabular-nums text-text-2">
            {item.limit ? t("employee.limitPerDay", { count: item.limit }) : t("employee.runLimitPlaceholder")}
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={() => setEditing(index)}>
            {t("common.edit")}
          </Button>
        </Row>
      ))}
      {editing !== null && (
        <RuleSheet
          rule={rule}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            onChange(
              editing === "new" ? [...value, next] : value.map((item, index) => (index === editing ? next : item)),
            )
            setEditing(null)
          }}
          onRemove={() => {
            onChange(value.filter((_, index) => index !== editing))
            setEditing(null)
          }}
        />
      )}
    </>
  )
}
