import { useState, useEffect, useMemo } from "react"

import { Button } from "@/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import { ScrollArea } from "@/components/ui/scroll-area"

import type { MCPConfig, SupportedModel } from "@/data/mcp-config"
import { createMcpId } from "@/data/mcp-config"
import type { AIBotItem } from "@/data/aibots"
import { useI18n } from "@/lib/i18n-context"

const CONFIG_EXAMPLES = {
  http: JSON.stringify(
    {
      transport: "streamable_http",
      url: "https://mcp.example.com/mcp",
      headers: { Authorization: "Bearer YOUR_TOKEN" },
    },
    null,
    2,
  ),
  sse: JSON.stringify(
    {
      transport: "sse",
      url: "https://mcp.example.com/sse",
      headers: { Authorization: "Bearer YOUR_TOKEN" },
    },
    null,
    2,
  ),
  stdio: JSON.stringify(
    {
      transport: "stdio",
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "/path"],
    },
    null,
    2,
  ),
} as const

export interface MCPEditorSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  mcp: MCPConfig | null
  bots: AIBotItem[]
  onSave: (mcp: MCPConfig) => void
}

export const MCPEditorSheet = ({
  open,
  onOpenChange,
  mcp,
  bots,
  onSave,
}: MCPEditorSheetProps) => {
  const { t } = useI18n()
  const [name, setName] = useState("")
  const [config, setConfig] = useState("")
  const [supportedModels, setSupportedModels] = useState<SupportedModel[]>([])
  const [enabled, setEnabled] = useState(true)
  const [configError, setConfigError] = useState("")

  // 将所有模型按AI厂商分组
  const modelsByBot = useMemo(() => {
    return bots.reduce((acc, bot) => {
      const models = bot.models ?? []
      if (models.length > 0) {
        acc[bot.value] = {
          label: bot.label,
          models: models.map((model) => ({
            value: model.value,
            label: model.label,
          })),
        }
      }
      return acc
    }, {} as Record<string, { label: string; models: { value: string; label: string }[] }>)
  }, [bots])

  useEffect(() => {
    if (mcp) {
      setName(mcp.name)
      setConfig(mcp.config)
      setSupportedModels(mcp.supportedModels ? [...mcp.supportedModels] : [])
      setEnabled(mcp.enabled)
    } else {
      setName("")
      setConfig("")
      setSupportedModels([])
      setEnabled(true)
    }
    setConfigError("")
  }, [mcp, open])

  const validateConfig = (configText: string): boolean => {
    if (!configText.trim()) {
      setConfigError("")
      return true
    }
    try {
      JSON.parse(configText)
      setConfigError("")
      return true
    } catch {
      setConfigError(t("mcp.configInvalid"))
      return false
    }
  }

  const handleConfigChange = (value: string) => {
    setConfig(value)
    validateConfig(value)
  }

  const handleToggleModel = (model: { value: string; label: string }, checked: boolean | string) => {
    const isChecked = checked === true
    if (isChecked) {
      setSupportedModels((prev) => {
        if (prev.some((item) => item.id === model.value)) {
          return prev
        }
        return [...prev, { id: model.value, name: model.label }]
      })
      return
    }
    setSupportedModels((prev) => prev.filter((m) => m.id !== model.value))
  }

  const normalizeModels = (models: SupportedModel[]) =>
    [...models]
      .map((model) => ({ id: model.id, name: model.name }))
      .sort((a, b) => a.id.localeCompare(b.id))

  const handleSave = () => {
    if (!name.trim()) {
      return
    }
    if (!validateConfig(config)) {
      return
    }
    const id = mcp?.id ?? createMcpId()
    onSave({
      id,
      name: name.trim(),
      config,
      supportedModels,
      enabled,
    })
    onOpenChange(false)
  }

  const hasChanges = mcp
    ? name !== mcp.name ||
      config !== mcp.config ||
      enabled !== mcp.enabled ||
      JSON.stringify(normalizeModels(supportedModels)) !==
        JSON.stringify(normalizeModels(mcp.supportedModels ?? []))
    : name.trim() !== "" || config.trim() !== "" || supportedModels.length > 0 || !enabled

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        onEscapeKeyDown={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <SheetHeader>
          <SheetTitle>{mcp ? t("mcp.editTitle") : t("mcp.addTitle")}</SheetTitle>
          <SheetDescription>{t("mcp.description")}</SheetDescription>
        </SheetHeader>

        <ScrollArea className="min-h-0 flex-1">
          <div className="flex flex-col gap-5 px-drawer pb-6 pt-2">
            {/* MCP名称 */}
            <div className="space-y-2">
              <Label htmlFor="mcp-name">
                {t("mcp.name")}
              </Label>
              <Input
                id="mcp-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("mcp.namePlaceholder")}
                maxLength={100}
              />
            </div>

            {/* MCP配置 */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <Label htmlFor="mcp-config">
                  {t("mcp.config")}
                </Label>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-text-2">
                    <span>{t("mcp.exampleLabel")}</span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleConfigChange(CONFIG_EXAMPLES.http)}
                    >
                      {t("mcp.exampleHttp")}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleConfigChange(CONFIG_EXAMPLES.sse)}
                    >
                      {t("mcp.exampleSse")}
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => handleConfigChange(CONFIG_EXAMPLES.stdio)}
                    >
                      {t("mcp.exampleStdio")}
                    </Button>
                  </div>
                </div>
                <Textarea
                  id="mcp-config"
                  value={config}
                  onChange={(e) => handleConfigChange(e.target.value)}
                  placeholder={t("mcp.configPlaceholder")}
                  rows={10}
                  aria-invalid={Boolean(configError)}
                />
                {configError && (
                  <p className="text-xs text-danger-text">{configError}</p>
                )}
                <p className="text-xs text-text-2">
                  {t("mcp.configTip")}
                </p>
            </div>

            {/* 支持的模型 */}
            <div className="space-y-3">
              <Label>
                {t("mcp.supportedModels")}
              </Label>
              <div className="space-y-4 rounded-lg bg-block p-4 max-h-96 overflow-y-auto">
                {Object.entries(modelsByBot).map(([botValue, botInfo]) => (
                  <div key={botValue} className="space-y-2">
                    <div className="font-medium text-sm text-text-2">
                      {botInfo.label}
                    </div>
                    <div className="space-y-2 pl-4">
                      {botInfo.models.map((model) => (
                        <Checkbox
                          key={model.value}
                          id={`model-${model.value}`}
                          checked={supportedModels.some((m) => m.id === model.value)}
                          onCheckedChange={(checked) => handleToggleModel(model, checked)}
                        >
                          {model.label}
                        </Checkbox>
                      ))}
                    </div>
                  </div>
                ))}
                {Object.keys(modelsByBot).length === 0 && (
                  <p className="text-sm text-text-2 text-center py-4">
                    {t("sheet.models.empty")}
                  </p>
                )}
              </div>
              <p className="text-xs text-text-2">
                {t("mcp.supportedModelsTip")}
              </p>
            </div>
          </div>
        </ScrollArea>

        <SheetFooter>
          <div className="flex flex-1 flex-wrap justify-between gap-3">
            <div className="flex items-center gap-2">
              <Label htmlFor="mcp-enabled">
                {t("mcp.enabled")}
              </Label>
              <Switch
                id="mcp-enabled"
                checked={enabled}
                onCheckedChange={setEnabled}
              />
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => onOpenChange(false)}
              >
                {t("mcp.cancel")}
              </Button>
              <Button
                type="button"
                onClick={handleSave}
                disabled={!name.trim() || !!configError || !hasChanges}
              >
                {t("mcp.save")}
              </Button>
            </div>
          </div>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
