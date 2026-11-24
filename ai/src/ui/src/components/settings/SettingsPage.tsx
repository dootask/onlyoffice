import { useState } from "react"
import { ChevronRight, Plus } from "lucide-react"

import { BackgroundModelsSection } from "./BackgroundModelsSection"
import { FloatButtonRow } from "./FloatButtonRow"
import { MCPEditorSheet } from "./MCPEditorSheet"
import { LoadState } from "@/components/layout/LoadState"
import { ProactiveSettingSection } from "@/components/proactive/ProactiveSettingSection"
import { Rows, Section } from "@/components/layout/Section"
import { Button } from "@/components/ui/button"
import type { MCPConfig } from "@/data/mcp-config"
import { MCP_ALL, MCP_PREFIX, type Employee, type EnabledModel } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"

interface Props {
  mcps: { data: MCPConfig[] | null; error: string; reload: () => void }
  employees: Employee[]
  models: EnabledModel[]
  onSaveMcps: (mcps: MCPConfig[]) => Promise<void>
  onOpenProactive: () => void
  onOpenMemory: () => void
}

export const SettingsPage = ({ mcps, employees, models, onSaveMcps, onOpenProactive, onOpenMemory }: Props) => {
  const { t } = useI18n()
  const [editing, setEditing] = useState<{ mcp: MCPConfig | null } | null>(null)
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
            <Button type="button" size="sm" variant="secondary" onClick={() => setEditing({ mcp: null })}>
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
                onClick={() => setEditing({ mcp })}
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

      <Section title={t("settings.personal")} hint={t("settings.personalHint")}>
        <Rows>
          <FloatButtonRow />
          {(
            [
              ["proactive.mine", "proactive.mineHint", onOpenProactive],
              ["home.memory", "home.memoryHint", onOpenMemory],
            ] as const
          ).map(([title, hint, open]) => (
            <button key={title} type="button" className="flex min-h-14 w-full items-center gap-3 py-3 text-left" onClick={open}>
              <span className="min-w-0 flex-1">
                <span className="block text-sm">{t(title)}</span>
                <span className="mt-0.5 block text-xs text-text-2">{t(hint)}</span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-text-3" />
            </button>
          ))}
        </Rows>
      </Section>

      {editing && list && (
        <MCPEditorSheet
          mcp={editing.mcp}
          models={models}
          onSave={(saved) =>
            onSaveMcps(editing.mcp ? list.map((mcp) => (mcp.id === saved.id ? saved : mcp)) : [...list, saved])
          }
          onRemove={(id) => onSaveMcps(list.filter((mcp) => mcp.id !== id))}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
