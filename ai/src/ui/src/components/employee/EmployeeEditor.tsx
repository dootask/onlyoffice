import { useState } from "react"
import { ArrowLeft, Loader2 } from "lucide-react"
import { toast } from "@dootask/tools"

import { AvatarPicker } from "./AvatarPicker"
import { LimitRules } from "./LimitRules"
import { ModelPicker } from "./ModelPicker"
import { ScopePicker } from "./ScopePicker"
import { SkillPicker } from "./SkillPicker"
import { Page } from "@/components/layout/Page"
import { Row, Rows, Section } from "@/components/layout/Section"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import type { MCPConfig } from "@/data/mcp-config"
import { useBackLayer } from "@/lib/back-stack"
import {
  createEmployee,
  parseLimit,
  updateEmployee,
  type Employee,
  type EmployeeDraft,
  type EmployeePreset,
  type EnabledModel,
  type Skill,
} from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"

const INSTRUCTIONS_MAX = 20000

const FIELDS = ["name", "avatar", "intro", "skills", "model", "scope", "run_limit", "run_limit_rules", "instructions"] as const

interface Props {
  /** 已有员工带 userid；新建时是模板给的初值 */
  initial: Employee | (EmployeeDraft & { preset: EmployeePreset })
  models: EnabledModel[]
  skills: { data: Skill[] | null; error: string; reload: () => void }
  mcps: MCPConfig[] | null
  onClose: () => void
  onSaved: (employee: Employee) => void
}

export const EmployeeEditor = ({ initial, models, skills, mcps, onClose, onSaved }: Props) => {
  const { t } = useI18n()
  const { showError, confirmDiscard } = useFeedback()
  const [draft, setDraft] = useState<EmployeeDraft>(initial)
  const [saving, setSaving] = useState(false)
  const [uploading, setUploading] = useState(false)

  const creating = !("userid" in initial)
  const changed = FIELDS.filter((field) => JSON.stringify(draft[field]) !== JSON.stringify(initial[field]))
  const set = (values: Partial<EmployeeDraft>) => setDraft((current) => ({ ...current, ...values }))

  const leave = async () => {
    if (saving) return
    if (changed.length && !(await confirmDiscard())) return
    onClose()
  }
  useBackLayer(true, () => void leave())

  // 只查改过的：原有的超长补充说明和不足两个字的旧名称照常能存别的字段
  const invalid = () => {
    const edited = (field: (typeof FIELDS)[number]) => creating || changed.includes(field)
    const length = [...draft.name.trim()].length
    if (edited("name") && (length < 2 || length > 20)) return t("employee.nameInvalid")
    const { users } = draft.scope
    if (edited("scope") && users.type === "custom" && !users.departments.length && !users.userids.length) {
      return t("employee.usersRequired")
    }
    if (edited("instructions") && [...draft.instructions].length > INSTRUCTIONS_MAX) {
      return t("employee.instructionsTooLong")
    }
    return ""
  }

  const save = async () => {
    const reason = invalid()
    if (reason) {
      void toast.warning(reason)
      return
    }
    setSaving(true)
    try {
      const values: Partial<EmployeeDraft> = Object.fromEntries(changed.map((field) => [field, draft[field]]))
      const employee = creating
        ? await createEmployee({ ...draft, preset: initial.preset })
        : await updateEmployee(initial.userid, values)
      void toast.success(t(creating ? "employee.created" : "common.saved"))
      onSaved(employee)
    } catch (error) {
      showError(error, t("common.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Page
      header={
        <div className="flex min-w-0 items-center gap-1 pr-capsule-inset">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="-ml-2 h-capsule-height shrink-0"
            aria-label={t("common.back")}
            onClick={() => void leave()}
          >
            <ArrowLeft />
          </Button>
          <h1 className="truncate text-xl font-semibold leading-capsule">
            <span className="font-normal text-text-3">{t("tabs.employees")} / </span>
            {creating ? t("employee.newTitle") : initial.name}
          </h1>
        </div>
      }
      footer={
        <Button type="button" disabled={saving || uploading || (!creating && !changed.length)} onClick={() => void save()}>
          {saving && <Loader2 className="animate-spin" />}
          {t(creating ? "employee.create" : "common.save")}
        </Button>
      }
    >
      <div className="mx-auto max-w-3xl space-y-6 pb-2">
        <div className="flex items-start gap-4 rounded-2xl bg-block p-4">
          <AvatarPicker value={draft.avatar} onChange={(avatar) => set({ avatar })} onBusyChange={setUploading} />
          <div className="min-w-0 flex-1 space-y-2">
            <Input
              value={draft.name}
              maxLength={20}
              aria-label={t("employee.name")}
              placeholder={`${t("employee.name")} · ${t("employee.namePlaceholder")}`}
              onChange={(event) => set({ name: event.target.value })}
            />
            <Textarea
              value={draft.intro}
              rows={2}
              maxLength={255}
              aria-label={t("employee.intro")}
              placeholder={t("employee.introPlaceholder")}
              onChange={(event) => set({ intro: event.target.value })}
            />
          </div>
        </div>

        <Section
          title={t("employee.skills")}
          hint={t("employee.skillsHint")}
          action={<span className="text-xs text-text-3">{t("employee.skillsLibrary")}</span>}
        >
          <SkillPicker
            value={draft.skills}
            skills={skills.data}
            error={skills.error}
            onRetry={skills.reload}
            mcps={mcps}
            onChange={(next) => set({ skills: next })}
          />
          <p className="text-xs text-text-3">{t("employee.skillsNote")}</p>
        </Section>

        <Section title={t("employee.model")}>
          <ModelPicker value={draft.model} models={models} onChange={(model) => set({ model })} />
        </Section>

        <Section title={t("employee.scope")}>
          <Rows>
            <ScopePicker value={draft.scope.users} onChange={(users) => set({ scope: { ...draft.scope, users } })} />
            <Row title={t("employee.mention")} hint={t("employee.mentionHint")}>
              <Switch
                aria-label={t("employee.mention")}
                checked={draft.scope.mention}
                onCheckedChange={(mention) => set({ scope: { ...draft.scope, mention } })}
              />
            </Row>
            <Row title={t("employee.project")} hint={t("employee.projectHint")}>
              <Switch
                aria-label={t("employee.project")}
                checked={draft.scope.project}
                onCheckedChange={(project) => set({ scope: { ...draft.scope, project } })}
              />
            </Row>
            <Row title={t("employee.task")} hint={t("employee.taskHint")}>
              <Switch
                aria-label={t("employee.task")}
                checked={draft.scope.task}
                onCheckedChange={(task) => set({ scope: { ...draft.scope, task } })}
              />
            </Row>
            <Row title={t("employee.runLimit")}>
              <Input
                className="w-28"
                inputMode="numeric"
                value={draft.run_limit || ""}
                placeholder={t("employee.runLimitPlaceholder")}
                aria-label={t("employee.runLimit")}
                onChange={(event) => set({ run_limit: parseLimit(event.target.value) })}
              />
            </Row>
            <LimitRules value={draft.run_limit_rules} onChange={(run_limit_rules) => set({ run_limit_rules })} />
          </Rows>
        </Section>

        <Section title={t("employee.instructions")} hint={t("employee.instructionsHint")}>
          <Textarea
            rows={5}
            value={draft.instructions}
            aria-label={t("employee.instructions")}
            placeholder={t("employee.instructionsPlaceholder")}
            onChange={(event) => set({ instructions: event.target.value })}
          />
        </Section>

        {initial.preset === "assistant" && <p className="text-xs text-text-3">{t("employee.assistantNote")}</p>}
      </div>
    </Page>
  )
}
