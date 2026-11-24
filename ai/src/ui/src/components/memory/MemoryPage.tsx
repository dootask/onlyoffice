import { useState } from "react"
import { ArrowLeft, Loader2, Lock, Plus, Trash2, X } from "lucide-react"
import { dialog, fetchUsers, selectUsers, toast } from "@dootask/tools"

import { LoadState } from "@/components/layout/LoadState"
import { Page } from "@/components/layout/Page"
import { Row, Rows, Section } from "@/components/layout/Section"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { useBackLayer } from "@/lib/back-stack"
import { useI18n } from "@/lib/i18n-context"
import { clearMemory, deleteMemory, loadMemory, saveFocus, type Focus, type FocusDraft, type Memory } from "@/lib/memory"
import { useFeedback } from "@/lib/use-feedback"
import { useResource } from "@/lib/use-resource"

const draftOf = (focus: Focus): FocusDraft => ({
  projects: focus.projects.map((project) => project.id),
  users: focus.users.map((user) => user.userid),
  goals: focus.goals,
})

const sameDraft = (a: FocusDraft, b: FocusDraft) => JSON.stringify(a) === JSON.stringify(b)

/** 成员自己的关注与记忆：重点项目、重点的人、本周目标；AI 记下的记忆逐条删除或全部清空 */
export const MemoryPage = ({ parent, onClose }: { parent: string; onClose: () => void }) => {
  const { t } = useI18n()
  const { data, setData, error, reload } = useResource(loadMemory)

  useBackLayer(true, onClose)

  const content = () => {
    if (!data) return <LoadState error={error} onRetry={reload} />
    return (
      <div className="mx-auto max-w-3xl space-y-6 pb-2">
        <p className="flex items-start gap-1.5 text-sm text-text-2">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          {t("memory.intro")}
        </p>
        <FocusSection focus={data.focus} onSaved={(focus) => setData((current) => current && { ...current, focus })} />
        <MemorySection
          memories={data.memories}
          limit={data.memory_limit}
          onChange={(memories) => setData((current) => current && { ...current, memories })}
        />
      </div>
    )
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
            onClick={onClose}
          >
            <ArrowLeft />
          </Button>
          <h1 className="truncate text-xl font-semibold leading-capsule">
            <span className="font-normal text-text-3">{parent} / </span>
            {t("memory.title")}
          </h1>
        </div>
      }
    >
      {content()}
    </Page>
  )
}

const FocusSection = ({ focus, onSaved }: { focus: Focus; onSaved: (focus: Focus) => void }) => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const [draft, setDraft] = useState(() => draftOf(focus))
  const [names, setNames] = useState(() => new Map(focus.users.map((user) => [user.userid, user.nickname])))
  const [saving, setSaving] = useState(false)
  const { limits } = focus
  const goals = draft.goals.length ? draft.goals : [""]
  const changed = !sameDraft({ ...draft, goals: draft.goals.filter((goal) => goal.trim()) }, draftOf(focus))

  const toggleProject = (id: number, checked: boolean) =>
    setDraft((current) => ({
      ...current,
      projects: checked ? [...current.projects, id] : current.projects.filter((item) => item !== id),
    }))

  const setGoal = (index: number, value: string) =>
    setDraft((current) => {
      const next = current.goals.length ? [...current.goals] : [""]
      next[index] = value
      return { ...current, goals: next }
    })

  const removeGoal = (index: number) =>
    setDraft((current) => ({ ...current, goals: current.goals.filter((_, i) => i !== index) }))

  const pickUsers = async () => {
    try {
      const { users } = await selectUsers({
        selected: draft.users,
        includeBots: false,
        max: limits.users,
        title: t("memory.pickUsers"),
      })
      setDraft((current) => ({ ...current, users }))
      const unknown = users.filter((id) => !names.has(id))
      if (unknown.length) {
        const found = await fetchUsers(unknown)
        setNames((current) => new Map([...current, ...found.map((user) => [user.userid, user.nickname] as const)]))
      }
    } catch (reason) {
      if ((reason as { code?: string }).code !== "cancelled") showError(reason, t("common.error"))
    }
  }

  const save = async () => {
    setSaving(true)
    try {
      const saved = await saveFocus({ ...draft, goals: draft.goals.map((goal) => goal.trim()).filter(Boolean) })
      setDraft(draftOf(saved))
      onSaved(saved)
      void toast.success(t("common.saved"))
    } catch (reason) {
      showError(reason, t("common.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const fullProjects = draft.projects.length >= limits.projects

  return (
    <Section
      title={t("memory.focus")}
      hint={t("memory.focusHint")}
      action={
        <Button type="button" size="sm" disabled={!changed || saving} onClick={() => void save()}>
          {saving && <Loader2 className="animate-spin" />}
          {t("common.save")}
        </Button>
      }
    >
      <Rows>
        <div className="space-y-2 py-3">
          <div className="flex items-baseline gap-2">
            <span className="text-sm">{t("memory.goals")}</span>
            <span className="text-xs text-text-3">{t("memory.goalsHint")}</span>
          </div>
          {goals.map((goal, index) => (
            <div key={index} className="flex items-center gap-2">
              <Input
                value={goal}
                maxLength={limits.goal_max}
                placeholder={index === 0 ? t("memory.goalPlaceholder") : undefined}
                aria-label={t("memory.goals")}
                onChange={(event) => setGoal(index, event.target.value)}
              />
              {draft.goals.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="shrink-0"
                  aria-label={t("memory.removeGoal")}
                  onClick={() => removeGoal(index)}
                >
                  <X />
                </Button>
              )}
            </div>
          ))}
          {goals.length < limits.goals && goals[goals.length - 1].trim() !== "" && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setDraft((current) => ({ ...current, goals: [...goals, ""] }))}
            >
              <Plus />
              {t("memory.addGoal")}
            </Button>
          )}
        </div>

        <div className="space-y-2 py-3">
          <div className="flex items-baseline gap-2">
            <span className="text-sm">{t("memory.projects")}</span>
            <span className="text-xs tabular-nums text-text-3">
              {draft.projects.length}/{limits.projects}
            </span>
          </div>
          {focus.options.projects.length ? (
            <div className="grid max-h-64 grid-cols-1 gap-x-4 gap-y-2 overflow-y-auto sm:grid-cols-2">
              {focus.options.projects.map((project) => {
                const checked = draft.projects.includes(project.id)
                return (
                  <Checkbox
                    key={project.id}
                    checked={checked}
                    disabled={!checked && fullProjects}
                    onCheckedChange={(next) => toggleProject(project.id, next)}
                  >
                    <span className="truncate">{project.name}</span>
                  </Checkbox>
                )
              })}
            </div>
          ) : (
            <p className="text-xs text-text-3">{t("memory.projectsEmpty")}</p>
          )}
        </div>

        <Row
          stack
          title={t("memory.users")}
          hint={draft.users.length ? draft.users.map((id) => names.get(id) ?? `#${id}`).join(" · ") : t("memory.usersEmpty")}
        >
          <Button type="button" variant="secondary" size="sm" onClick={() => void pickUsers()}>
            {t("memory.pickUsers")}
          </Button>
        </Row>
      </Rows>
    </Section>
  )
}

const MemorySection = ({
  memories,
  limit,
  onChange,
}: {
  memories: Memory[]
  limit: number
  onChange: (memories: Memory[]) => void
}) => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const [busy, setBusy] = useState<number | "all" | null>(null)

  const remove = async (id: number) => {
    setBusy(id)
    try {
      await deleteMemory(id)
      onChange(memories.filter((memory) => memory.id !== id))
    } catch (reason) {
      showError(reason, t("common.saveFailed"))
    } finally {
      setBusy(null)
    }
  }

  const clear = async () => {
    const confirmed = await dialog.confirm({
      title: t("memory.clearTitle"),
      content: t("memory.clearContent"),
      okText: t("memory.clear"),
      cancelText: t("common.cancel"),
    })
    if (!confirmed) return
    setBusy("all")
    try {
      await clearMemory()
      onChange([])
      void toast.success(t("memory.cleared"))
    } catch (reason) {
      showError(reason, t("common.saveFailed"))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Section
      title={t("memory.memories")}
      hint={t("memory.memoryCount", { count: memories.length, limit })}
      action={
        memories.length > 0 && (
          <Button type="button" size="sm" variant="secondary" disabled={busy !== null} onClick={() => void clear()}>
            {busy === "all" && <Loader2 className="animate-spin" />}
            {t("memory.clear")}
          </Button>
        )
      }
    >
      <Rows>
        {!memories.length && <p className="py-6 text-center text-sm text-text-3">{t("memory.empty")}</p>}
        {memories.map((memory) => (
          <div key={memory.id} className="flex items-center gap-3 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm">{memory.content}</div>
              <div className="mt-0.5 text-xs text-text-3">
                {[memory.employee?.nickname, memory.created_at].filter(Boolean).join(" · ")}
              </div>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="shrink-0"
              aria-label={t("memory.remove")}
              title={t("memory.remove")}
              disabled={busy !== null}
              onClick={() => void remove(memory.id)}
            >
              {busy === memory.id ? <Loader2 className="animate-spin" /> : <Trash2 />}
            </Button>
          </div>
        ))}
      </Rows>
    </Section>
  )
}
