import { useRef, useState } from "react"
import { Loader2 } from "lucide-react"
import { dialog, toast } from "@dootask/tools"

import { FetchModelsDialog } from "./FetchModelsDialog"
import { ModelListTable, type ModelListTableHandle } from "./ModelListTable"
import { SheetBar } from "@/components/layout/SheetBar"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader } from "@/components/ui/sheet"
import type { MCPConfig } from "@/data/mcp-config"
import { MODELS_MAX_LENGTH, sourceName, type SourceType } from "@/data/sources"
import type { Sources } from "@/hooks/use-sources"
import { useBackLayer } from "@/lib/back-stack"
import { useI18n } from "@/lib/i18n-context"
import { mcpSupports } from "@/lib/mcp-storage"
import { parseModelNames, serializeModels, type ModelOption } from "@/lib/models"
import { fetchModels, missingForFetch, settingsOf, type Settings } from "@/lib/source-settings"
import { useFeedback } from "@/lib/use-feedback"

const MISSING = { login: "models.needLogin", baseUrl: "models.needBaseUrl", key: "models.needKey" } as const

interface Props {
  type: SourceType
  sources: Sources
  mcps: MCPConfig[] | null
  onSaveMcps: (mcps: MCPConfig[]) => Promise<void>
  onClose: () => void
}

export const ModelEditorSheet = ({ type, sources, mcps, onSaveMcps, onClose }: Props) => {
  const { t, lang } = useI18n()
  const { showError, confirmDiscard } = useFeedback()
  const [initial] = useState(() => serializeModels(parseModelNames(sources.saved?.[`${type}_models`])))
  const [value, setValue] = useState(initial)
  const [mcpDraft, setMcpDraft] = useState(mcps)
  const [added, setAdded] = useState<string[]>([])
  const [fetched, setFetched] = useState<ModelOption[] | null>(null)
  const [busy, setBusy] = useState<"fetch" | "save" | null>(null)
  const tableRef = useRef<ModelListTableHandle>(null)

  // 输入框失焦才回传，读表格里最新的值
  const latest = () => tableRef.current?.getSerializedValue() ?? value

  const close = async () => {
    if (busy === "save") return
    if ((latest() !== initial || mcpDraft !== mcps) && !(await confirmDiscard())) return
    onClose()
  }
  useBackLayer(true, () => void close())

  const fetchList = async () => {
    const settings = settingsOf(sources.values, type)
    const missing = missingForFetch(type, settings)
    if (missing) {
      void toast.warning(t(MISSING[missing]))
      return
    }
    setBusy("fetch")
    try {
      const models = await fetchModels(type, settings)
      if (!models.length) {
        void toast.warning(t("models.notFound"))
        return
      }
      setValue(latest())
      setFetched(models)
    } catch (error) {
      showError(error, t("models.fetchFailed"))
    } finally {
      setBusy(null)
    }
  }

  const append = (models: ModelOption[]) => {
    setValue(serializeModels([...parseModelNames(latest()), ...models]))
    setAdded(models.map((model) => model.value))
    setFetched(null)
  }

  const toggleMcp = (model: { id: string; name: string }, mcpId: string, checked: boolean) => {
    const target = mcpDraft?.find((mcp) => mcp.id === mcpId)
    if (!mcpDraft || !target) return
    const rest = target.supportedModels.filter((item) => item.id !== model.id)
    // 清空列表等于所有模型都能用
    if (!checked && !rest.length) {
      void toast.warning(t("models.mcpLastModel"))
      return
    }
    const supportedModels = checked ? [...rest, model] : rest
    setMcpDraft(mcpDraft.map((mcp) => (mcp === target ? { ...mcp, supportedModels } : mcp)))
  }

  const applyToAll = async (sourceId: string, models: { id: string; name: string }[]) => {
    if (!mcpDraft) return
    const confirmed = await dialog.confirm({
      title: t("models.mcpApplyAllConfirm"),
      okText: t("common.confirm"),
      cancelText: t("common.cancel"),
    })
    if (!confirmed) return
    const ids = new Set(models.map((model) => model.id))
    setMcpDraft(
      mcpDraft.map((mcp) => {
        if (!mcp.enabled || !mcp.supportedModels.length) return mcp
        const rest = mcp.supportedModels.filter((model) => !ids.has(model.id))
        const supportedModels = mcpSupports(mcp, sourceId) ? [...rest, ...models] : rest
        return supportedModels.length ? { ...mcp, supportedModels } : mcp
      }),
    )
  }

  const save = async () => {
    const next = latest()
    if (next.length > MODELS_MAX_LENGTH) {
      void toast.warning(t("models.tooLong"))
      return
    }
    setBusy("save")
    try {
      if (next !== initial) {
        const values: Settings = { [`${type}_models`]: next }
        const visible = parseModelNames(next).filter((model) => !model.hidden)
        const isVisible = (id = "") => visible.some((model) => model.value === id)
        const key = `${type}_model`
        // 原来的默认模型没了：表单里选的还在就用它，否则用第一个
        if (!isVisible(sources.saved?.[key])) {
          values[key] = isVisible(sources.values[key]) ? sources.values[key] : (visible[0]?.value ?? "")
        }
        await sources.savePartial(type, values)
      }
      if (mcpDraft && mcpDraft !== mcps) await onSaveMcps(mcpDraft)
      void toast.success(t("common.saved"))
      onClose()
    } catch (error) {
      showError(error, t("common.saveFailed"))
    } finally {
      setBusy(null)
    }
  }

  return (
    <Sheet open onOpenChange={(next) => !next && void close()}>
      <SheetContent
        className="max-w-4xl"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <SheetHeader>
          <SheetBar title={t("models.title")} onClose={() => void close()} />
          <SheetDescription>{sourceName(type, lang)}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-drawer pb-4">
          <ModelListTable
            ref={tableRef}
            value={value}
            onChange={setValue}
            maxLength={MODELS_MAX_LENGTH}
            disabled={busy === "save"}
            mcps={mcpDraft}
            onToggleModelMcp={toggleMcp}
            onApplyModelMcpToAll={(id, models) => void applyToAll(id, models)}
            highlightedValues={added}
          />
        </div>
        <SheetFooter>
          <Button type="button" variant="secondary" disabled={busy !== null} onClick={() => void fetchList()}>
            {busy === "fetch" && <Loader2 className="animate-spin" />}
            {t(busy === "fetch" ? "models.fetching" : "models.fetch")}
          </Button>
          <Button type="button" disabled={busy !== null} onClick={() => void save()}>
            {busy === "save" && <Loader2 className="animate-spin" />}
            {t("common.save")}
          </Button>
        </SheetFooter>
        {fetched && (
          <FetchModelsDialog
            models={fetched}
            existing={new Set(parseModelNames(value).map((model) => model.value))}
            onClose={() => setFetched(null)}
            onConfirm={append}
          />
        )}
      </SheetContent>
    </Sheet>
  )
}
