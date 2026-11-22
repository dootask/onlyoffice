import { useEffect, useRef, useState, type ReactNode } from "react"
import { ChevronDown, Loader2 } from "lucide-react"
import { openWindow, toast } from "@dootask/tools"

import { AccountPanel } from "./AccountPanel"
import { ModelEditorSheet } from "./ModelEditorSheet"
import { LoadState } from "@/components/layout/LoadState"
import { SheetBar } from "@/components/layout/SheetBar"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader } from "@/components/ui/sheet"
import type { MCPConfig } from "@/data/mcp-config"
import { sourceAvatar, sourceName, SOURCES, type SourceType } from "@/data/sources"
import type { Dooai } from "@/hooks/use-dooai"
import type { Sources } from "@/hooks/use-sources"
import { useBackLayer } from "@/lib/back-stack"
import { useI18n } from "@/lib/i18n-context"
import { parseModelNames } from "@/lib/models"
import { useFeedback } from "@/lib/use-feedback"
import { cn } from "@/lib/utils"

const Field = ({ label, link, hint, children }: { label: string; link?: string; hint?: string; children: ReactNode }) => {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-1.5 md:flex-row md:gap-4">
      <div className="flex shrink-0 flex-wrap items-center gap-x-2 md:min-h-8 md:w-36">
        <Label>{label}</Label>
        {link && (
          <button type="button" className="text-xs text-link" onClick={() => void openWindow(link)}>
            {t("sheet.howToGet")}
          </button>
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        {children}
        {hint && <p className="text-xs text-text-2">{hint}</p>}
      </div>
    </div>
  )
}

const SourceNav = ({
  type,
  dirty,
  onSelect,
}: {
  type: SourceType
  dirty: (type: SourceType) => boolean
  onSelect: (type: SourceType) => void
}) => {
  const { lang } = useI18n()
  const activeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [type])

  return (
    <nav className="flex shrink-0 gap-1 overflow-x-auto px-drawer pb-3 md:w-52 md:flex-col md:overflow-y-auto md:pr-2">
      {SOURCES.map((source) => (
        <button
          key={source.type}
          ref={source.type === type ? activeRef : undefined}
          type="button"
          aria-current={source.type === type}
          className={cn(
            "flex shrink-0 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm",
            source.type === type ? "bg-primary-soft text-primary-text" : "hover:bg-fill-hover",
          )}
          onClick={() => onSelect(source.type)}
        >
          <img src={sourceAvatar(source.type)} alt="" className="h-5 w-5 rounded-full" />
          <span className="whitespace-nowrap">{sourceName(source.type, lang)}</span>
          {dirty(source.type) && <span className="h-1.5 w-1.5 rounded-full bg-warning" />}
        </button>
      ))}
    </nav>
  )
}

interface FormProps {
  type: SourceType
  sources: Sources
  dooai: Dooai
  onEditModels: () => void
}

const SourceForm = ({ type, sources, dooai, onEditModels }: FormProps) => {
  const { t } = useI18n()
  const [advanced, setAdvanced] = useState(false)
  const source = SOURCES.find((item) => item.type === type)
  const value = (field: string) => sources.values[`${type}_${field}`] ?? ""
  const set = (field: string, next: string) => sources.change(`${type}_${field}`, next)

  const models = parseModelNames(value("models"))
  const visible = [...new Map(models.filter((model) => !model.hidden).map((model) => [model.value, model])).values()]
  const hidden = models.filter((model) => model.hidden).length
  const selected = visible.some((model) => model.value === value("model")) ? value("model") : ""

  const isDooai = type === "dooai"
  const baseUrlOnTop = type === "ollama"
  const customized =
    !["", "0.7"].includes(value("temperature")) ||
    (!isDooai && Boolean(value("agency"))) ||
    (!isDooai && !baseUrlOnTop && Boolean(value("base_url")))

  const baseUrl = (
    <Field label={t("sheet.baseUrl")}>
      <Input
        value={value("base_url")}
        placeholder={baseUrlOnTop ? "" : t("sheet.baseUrlPlaceholder")}
        onChange={(event) => set("base_url", event.target.value)}
      />
    </Field>
  )

  return (
    <div className="space-y-5">
      {isDooai ? (
        <AccountPanel dooai={dooai} />
      ) : (
        <>
          {baseUrlOnTop && baseUrl}
          <Field label={t("sheet.apiKey")} link={source?.keyLink}>
            <Input
              type="password"
              value={value("key")}
              autoComplete="new-password"
              onChange={(event) => set("key", event.target.value)}
            />
          </Field>
        </>
      )}

      <Field label={t("sheet.models")} link={source?.modelsLink}>
        <div className="flex min-h-8 items-center justify-between gap-3">
          <span className="text-sm text-text-2">
            {hidden
              ? t("sheet.modelsSummaryHidden", { count: models.length, hidden })
              : t("sheet.modelsSummary", { count: models.length })}
          </span>
          <Button type="button" size="sm" variant="secondary" onClick={onEditModels}>
            {t("sheet.edit")}
          </Button>
        </div>
      </Field>

      <Field label={t("sheet.defaultModel")}>
        <Select value={selected} disabled={!visible.length} onValueChange={(next) => next && set("model", next)}>
          <SelectTrigger className="w-full">
            <SelectValue placeholder={t("sheet.defaultModelPlaceholder")} />
          </SelectTrigger>
          <SelectContent>
            {visible.map((model) => (
              <SelectItem key={model.value} value={model.value}>
                {model.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <div className="space-y-5 rounded-2xl bg-block p-4">
        <button
          type="button"
          className="flex w-full items-center gap-2 text-left"
          aria-expanded={advanced}
          onClick={() => setAdvanced(!advanced)}
        >
          <span className="text-sm font-semibold">{t("sheet.advanced")}</span>
          <span className="min-w-0 flex-1 truncate text-xs text-text-3">
            {t(customized ? "sheet.advancedChanged" : isDooai ? "sheet.advancedTemperatureDefault" : "sheet.advancedDefault")}
          </span>
          <ChevronDown className={cn("h-4 w-4 text-text-3 transition-transform", advanced && "rotate-180")} />
        </button>
        {advanced && (
          <>
            {!isDooai && !baseUrlOnTop && baseUrl}
            {!isDooai && (
              <Field label={t("sheet.agency")} hint={type === "gemini" ? t("sheet.agencyHttpOnly") : undefined}>
                <Input
                  value={value("agency")}
                  placeholder={t("sheet.agencyPlaceholder")}
                  onChange={(event) => set("agency", event.target.value)}
                />
              </Field>
            )}
            <Field label={t("sheet.temperature")} hint={t("sheet.temperatureHint")}>
              <Input
                value={value("temperature")}
                inputMode="decimal"
                placeholder="0.7"
                onChange={(event) => set("temperature", event.target.value)}
              />
            </Field>
          </>
        )}
      </div>
    </div>
  )
}

interface Props {
  type: SourceType
  sources: Sources
  dooai: Dooai
  mcps: MCPConfig[] | null
  onSaveMcps: (mcps: MCPConfig[]) => Promise<void>
  onSelect: (type: SourceType) => void
  onClose: () => void
}

export const SourceSheet = ({ type, sources, dooai, mcps, onSaveMcps, onSelect, onClose }: Props) => {
  const { t, lang } = useI18n()
  const { showError } = useFeedback()
  const [editingModels, setEditingModels] = useState(false)
  useBackLayer(true, onClose)

  const submit = async () => {
    try {
      await sources.submit(type)
      void toast.success(t("common.saved"))
    } catch (error) {
      showError(error, t("common.saveFailed"))
    }
  }

  const reload = async () => {
    try {
      await sources.reload(type)
    } catch (error) {
      showError(error, t("common.loadFailed"))
    }
  }

  const dirty = sources.dirty(type)
  const busy = sources.saving !== null || sources.reloading !== null

  return (
    <Sheet open onOpenChange={(next) => !next && onClose()}>
      <SheetContent>
        <SheetHeader>
          <SheetBar title={t("sheet.title")} onClose={onClose} />
          <SheetDescription className="sr-only">{sourceName(type, lang)}</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <SourceNav type={type} dirty={sources.dirty} onSelect={onSelect} />
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto px-drawer pb-6 pt-1">
            {sources.reloading === type ? (
              <LoadState error="" onRetry={reload} />
            ) : (
              <SourceForm key={type} type={type} sources={sources} dooai={dooai} onEditModels={() => setEditingModels(true)} />
            )}
          </div>
        </div>
        <SheetFooter>
          <Button type="button" variant="secondary" disabled={busy} onClick={() => void reload()}>
            {t("sheet.reload")}
          </Button>
          <div className="flex gap-3">
            {dirty && (
              <Button type="button" variant="secondary" disabled={busy} onClick={() => sources.reset(type)}>
                {t("sheet.reset")}
              </Button>
            )}
            <Button type="button" disabled={busy || !dirty} onClick={() => void submit()}>
              {sources.saving === type && <Loader2 className="animate-spin" />}
              {t(sources.saving === type ? "sheet.submitting" : "sheet.submit")}
            </Button>
          </div>
        </SheetFooter>
        {editingModels && (
          <ModelEditorSheet
            type={type}
            sources={sources}
            mcps={mcps}
            onSaveMcps={onSaveMcps}
            onClose={() => setEditingModels(false)}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}
