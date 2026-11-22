import { useState } from "react"
import { Loader2 } from "lucide-react"
import { dialog, toast } from "@dootask/tools"

import { ModelChecklist } from "@/components/layout/ModelChecklist"
import { Segmented } from "@/components/layout/Segmented"
import { SheetBar } from "@/components/layout/SheetBar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader } from "@/components/ui/sheet"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { createMcpId, type MCPConfig } from "@/data/mcp-config"
import { useBackLayer } from "@/lib/back-stack"
import type { EnabledModel } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"

const pretty = (value: object) => JSON.stringify(value, null, 2)

const EXAMPLES = [
  {
    label: "mcp.exampleHttp",
    config: pretty({
      transport: "streamable_http",
      url: "https://mcp.example.com/mcp",
      headers: { Authorization: "Bearer YOUR_TOKEN" },
    }),
  },
  {
    label: "mcp.exampleSse",
    config: pretty({
      transport: "sse",
      url: "https://mcp.example.com/sse",
      headers: { Authorization: "Bearer YOUR_TOKEN" },
    }),
  },
  {
    label: "mcp.exampleStdio",
    config: pretty({
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "/path"],
    }),
  },
] as const

const isJson = (text: string) => {
  if (!text.trim()) return true
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

interface Props {
  /** null = 新增 */
  mcp: MCPConfig | null
  models: EnabledModel[]
  onSave: (mcp: MCPConfig) => Promise<void>
  onRemove: (id: string) => Promise<void>
  onClose: () => void
}

export const MCPEditorSheet = ({ mcp, models, onSave, onRemove, onClose }: Props) => {
  const { t } = useI18n()
  const { showError, confirmDiscard } = useFeedback()
  const [initial] = useState<MCPConfig>(
    () => mcp ?? { id: createMcpId(), name: "", config: "", supportedModels: [], enabled: true },
  )
  const [draft, setDraft] = useState(initial)
  const [restricted, setRestricted] = useState(initial.supportedModels.length > 0)
  const [saving, setSaving] = useState(false)

  const result: MCPConfig = { ...draft, supportedModels: restricted ? draft.supportedModels : [] }
  const changed = JSON.stringify(result) !== JSON.stringify(initial) || restricted !== initial.supportedModels.length > 0
  const validConfig = isJson(draft.config)
  const set = (values: Partial<MCPConfig>) => setDraft((current) => ({ ...current, ...values }))

  const close = async () => {
    if (saving) return
    if (changed && !(await confirmDiscard())) return
    onClose()
  }
  useBackLayer(true, () => void close())

  const run = async (action: () => Promise<void>) => {
    setSaving(true)
    try {
      await action()
      void toast.success(t("common.saved"))
      onClose()
    } catch (error) {
      showError(error, t("common.saveFailed"))
    } finally {
      setSaving(false)
    }
  }

  const save = () => {
    // 空列表代表所有模型，不能当成“一个都不选”存进去
    if (restricted && !draft.supportedModels.length) {
      void toast.warning(t("mcp.someModelsRequired"))
      return
    }
    void run(() => onSave({ ...result, name: result.name.trim() }))
  }

  const remove = async () => {
    const confirmed = await dialog.confirm({
      title: t("mcp.removeTitle"),
      content: t("mcp.removeContent"),
      okText: t("mcp.remove"),
      cancelText: t("common.cancel"),
    })
    if (confirmed) await run(() => onRemove(initial.id))
  }

  return (
    <Sheet open onOpenChange={(next) => !next && void close()}>
      <SheetContent
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <SheetHeader>
          <SheetBar title={t(mcp ? "mcp.editTitle" : "mcp.addTitle")} onClose={() => void close()} />
          <SheetDescription>{t("mcp.description")}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-drawer pb-6 pt-2">
          <div className="space-y-2">
            <Label htmlFor="mcp-name">{t("mcp.name")}</Label>
            <Input
              id="mcp-name"
              value={draft.name}
              maxLength={100}
              placeholder={t("mcp.namePlaceholder")}
              onChange={(event) => set({ name: event.target.value })}
            />
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label htmlFor="mcp-config">{t("mcp.config")}</Label>
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-2">
                <span>{t("mcp.example")}</span>
                {EXAMPLES.map(({ label, config }) => (
                  <Button key={label} type="button" variant="secondary" size="sm" onClick={() => set({ config })}>
                    {t(label)}
                  </Button>
                ))}
              </div>
            </div>
            <Textarea
              id="mcp-config"
              rows={10}
              value={draft.config}
              placeholder={t("mcp.configPlaceholder")}
              aria-invalid={!validConfig}
              onChange={(event) => set({ config: event.target.value })}
            />
            {!validConfig && <p className="text-xs text-danger-text">{t("mcp.configInvalid")}</p>}
            <p className="text-xs text-text-2">{t("mcp.configHint")}</p>
          </div>

          <div className="space-y-3">
            <Label className="block">{t("mcp.supportedModels")}</Label>
            <Segmented
              value={restricted ? "some" : "all"}
              options={[
                { value: "all", label: t("mcp.allModels") },
                { value: "some", label: t("mcp.someModels") },
              ]}
              onChange={(next) => setRestricted(next === "some")}
            />
            {restricted && (
              <div className="rounded-2xl bg-block p-4">
                <ModelChecklist
                  models={models}
                  isChecked={(model) => draft.supportedModels.some((item) => item.id === model.name)}
                  onToggle={(model, checked) => {
                    const rest = draft.supportedModels.filter((item) => item.id !== model.name)
                    set({ supportedModels: checked ? [...rest, { id: model.name, name: model.label }] : rest })
                  }}
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-between">
            <Label>{t("mcp.enabled")}</Label>
            <Switch aria-label={t("mcp.enabled")} checked={draft.enabled} onCheckedChange={(enabled) => set({ enabled })} />
          </div>
        </div>
        <SheetFooter>
          {mcp ? (
            <Button type="button" variant="destructive" disabled={saving} onClick={() => void remove()}>
              {t("mcp.remove")}
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" disabled={saving || !draft.name.trim() || !validConfig || !changed} onClick={save}>
            {saving && <Loader2 className="animate-spin" />}
            {t("common.save")}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
