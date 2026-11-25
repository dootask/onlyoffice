import { ChevronRight, Plus } from "lucide-react"

import { BackgroundModelsSection } from "./BackgroundModelsSection"
import { MCPEditorSheet } from "./MCPEditorSheet"
import { DrawerHost } from "@/components/layout/Drawer"
import { LoadState } from "@/components/layout/LoadState"
import { ProactiveSettingSection } from "@/components/proactive/ProactiveSettingSection"
import { Rows, Section } from "@/components/layout/Section"
import { Button } from "@/components/ui/button"
import type { MCPConfig } from "@/data/mcp-config"
import { MCP_ALL, MCP_PREFIX, type Employee, type EnabledModel } from "@/lib/employees"
import { useDrawer } from "@/lib/drawer-state"
import { useI18n } from "@/lib/i18n-context"

interface Props {
  mcps: { data: MCPConfig[] | null; error: string; reload: () => void }
  employees: Employee[]
  models: EnabledModel[]
  onSaveMcps: (mcps: MCPConfig[]) => Promise<void>
}

export const SettingsPage = ({ mcps, employees, models, onSaveMcps }: Props) => {
  const { t } = useI18n()
  const editor = useDrawer<{ mcp: MCPConfig | null }>()
  const list = mcps.data

  const usedBy = (id: string) =>
    employees.filter(
      ({ status, skills }) => status === 1 && (skills.includes(MCP_ALL) || skills.includes(MCP_PREFIX + id)),
    ).length

  return (
    <div className="space-y-6">
      <Section
        title={t("mcp.title")}
        action={
          list && (
            <Button type="button" size="sm" variant="secondary" onClick={() => editor.show({ mcp: null })}>
              <Plus />
              {t("mcp.add")}
            </Button>
          )
        }
      >
        {!list ? (
          <LoadState error={mcps.error} onRetry={mcps.reload} />
        ) : (
          <Rows>
            {!list.length && <p className="py-6 text-center text-sm text-text-3">{t("mcp.empty")}</p>}
            {list.map((mcp) => (
              <button
                key={mcp.id}
                type="button"
                className="flex w-full items-center gap-3 py-3 text-left"
                onClick={() => editor.show({ mcp })}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{mcp.name || mcp.id}</span>
                  <span className="mt-0.5 block text-xs text-text-2">
                    {mcp.enabled ? t("mcp.usedBy", { count: usedBy(mcp.id) }) : t("mcp.off")}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-text-3" />
              </button>
            ))}
          </Rows>
        )}
      </Section>

      <BackgroundModelsSection />

      <ProactiveSettingSection />

      {list && (
        <DrawerHost drawer={editor}>
          {({ mcp: current }) => (
            <MCPEditorSheet
              mcp={current}
              models={models}
              onSave={(saved) =>
                onSaveMcps(current ? list.map((mcp) => (mcp.id === saved.id ? saved : mcp)) : [...list, saved])
              }
              onRemove={(id) => onSaveMcps(list.filter((mcp) => mcp.id !== id))}
              onClose={editor.close}
            />
          )}
        </DrawerHost>
      )}
    </div>
  )
}
