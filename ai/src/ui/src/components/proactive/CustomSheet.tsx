import { useState } from "react"
import { Loader2 } from "lucide-react"
import { dialog, toast } from "@dootask/tools"

import { WEEKDAYS } from "./schedule"
import { Segmented } from "@/components/layout/Segmented"
import { SheetBar } from "@/components/layout/SheetBar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { useBackLayer } from "@/lib/back-stack"
import { useI18n } from "@/lib/i18n-context"
import { deleteCustom, saveCustom, type Custom, type CustomDraft, type Repeat } from "@/lib/proactive"
import { cn } from "@/lib/utils"
import { useFeedback } from "@/lib/use-feedback"

const PROMPT_MAX = 500
const TITLE_MAX = 50

const BLANK: CustomDraft = { title: "", prompt: "", schedule: { repeat: "workday", days: [], time: "09:00" }, enabled: true }

interface Props {
  /** null = 新建 */
  custom: Custom | null
  onSaved: (custom: Custom) => void
  onRemoved: (id: number) => void
  onClose: () => void
}

/** 自定义项：一句话要做的事加周期 */
export const CustomSheet = ({ custom, onSaved, onRemoved, onClose }: Props) => {
  const { t } = useI18n()
  const { showError, confirmDiscard } = useFeedback()
  const [initial] = useState<CustomDraft>(() => custom ?? BLANK)
  const [draft, setDraft] = useState(initial)
  const [saving, setSaving] = useState(false)

  const changed = JSON.stringify(draft) !== JSON.stringify(initial)
  const set = (values: Partial<CustomDraft>) => setDraft((current) => ({ ...current, ...values }))
  const setSchedule = (values: Partial<CustomDraft["schedule"]>) =>
    setDraft((current) => ({ ...current, schedule: { ...current.schedule, ...values } }))

  const close = async () => {
    if (saving) return
    if (changed && !(await confirmDiscard())) return
    onClose()
  }
  useBackLayer(true, () => void close())

  const toggleDay = (day: number) => {
    const { days } = draft.schedule
    setSchedule({ days: days.includes(day) ? days.filter((item) => item !== day) : [...days, day].sort() })
  }

  const save = async () => {
    const { schedule } = draft
    if (!draft.prompt.trim()) {
      void toast.warning(t("proactive.promptRequired"))
      return
    }
    if (schedule.repeat === "weekly" && !schedule.days.length) {
      void toast.warning(t("proactive.daysRequired"))
      return
    }
    setSaving(true)
    try {
      const saved = await saveCustom({
        ...draft,
        title: draft.title.trim(),
        prompt: draft.prompt.trim(),
        schedule: { ...schedule, days: schedule.repeat === "weekly" ? schedule.days : [] },
      })
      void toast.success(t("common.saved"))
      onSaved(saved)
    } catch (error) {
      showError(error, t("common.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    if (!custom) return
    const confirmed = await dialog.confirm({
      title: t("proactive.removeTitle"),
      okText: t("proactive.remove"),
      cancelText: t("common.cancel"),
    })
    if (!confirmed) return
    setSaving(true)
    try {
      await deleteCustom(custom.id)
      void toast.success(t("proactive.removed"))
      onRemoved(custom.id)
    } catch (error) {
      showError(error, t("common.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Sheet open onOpenChange={(next) => !next && void close()}>
      <SheetContent
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <SheetHeader>
          <SheetBar title={t(custom ? "proactive.editTitle" : "proactive.addTitle")} onClose={() => void close()} />
          <SheetDescription>{t("proactive.description")}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-drawer pb-6 pt-2">
          <div className="space-y-2">
            <Label htmlFor="custom-prompt">{t("proactive.prompt")}</Label>
            <Textarea
              id="custom-prompt"
              rows={5}
              value={draft.prompt}
              maxLength={PROMPT_MAX}
              placeholder={t("proactive.promptPlaceholder")}
              onChange={(event) => set({ prompt: event.target.value })}
            />
            <p className="text-right text-xs text-text-3">
              {draft.prompt.length}/{PROMPT_MAX}
            </p>
          </div>

          <div className="space-y-2">
            <Label htmlFor="custom-title">{t("proactive.name")}</Label>
            <Input
              id="custom-title"
              value={draft.title}
              maxLength={TITLE_MAX}
              placeholder={t("proactive.namePlaceholder")}
              onChange={(event) => set({ title: event.target.value })}
            />
          </div>

          <div className="space-y-3">
            <Label className="block">{t("proactive.repeat")}</Label>
            <Segmented<Repeat>
              value={draft.schedule.repeat}
              options={[
                { value: "workday", label: t("proactive.repeatWorkday") },
                { value: "daily", label: t("proactive.repeatDaily") },
                { value: "weekly", label: t("proactive.repeatWeekly") },
              ]}
              onChange={(repeat) => setSchedule({ repeat })}
            />
            {draft.schedule.repeat === "weekly" && (
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("proactive.days")}>
                {WEEKDAYS.map((name, index) => {
                  const day = index + 1
                  const on = draft.schedule.days.includes(day)
                  return (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={on}
                      className={cn(
                        "h-8 min-w-12 rounded-md px-2.5 text-sm transition-colors",
                        on ? "bg-primary text-white" : "bg-fill-button hover:bg-fill-button-hover",
                      )}
                      onClick={() => toggleDay(day)}
                    >
                      {t(`proactive.weekdays.${name}`)}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="custom-time">{t("proactive.time")}</Label>
            <Input
              id="custom-time"
              type="time"
              className="w-36"
              value={draft.schedule.time}
              onChange={(event) => event.target.value && setSchedule({ time: event.target.value })}
            />
          </div>

          <div className="flex items-center justify-between">
            <Label>{t("proactive.enabled")}</Label>
            <Switch aria-label={t("proactive.enabled")} checked={draft.enabled} onCheckedChange={(enabled) => set({ enabled })} />
          </div>
        </div>
        <SheetFooter>
          {custom ? (
            <Button type="button" variant="destructive" disabled={saving} onClick={() => void remove()}>
              {t("proactive.remove")}
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" disabled={saving || !draft.prompt.trim() || !changed} onClick={() => void save()}>
            {saving && <Loader2 className="animate-spin" />}
            {t("common.save")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
