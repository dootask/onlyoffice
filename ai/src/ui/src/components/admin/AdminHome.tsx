import { useState } from "react"

import { EmployeeEditor } from "@/components/employee/EmployeeEditor"
import { EmployeeList } from "@/components/employee/EmployeeList"
import { TemplatePicker } from "@/components/employee/TemplatePicker"
import { LoadState } from "@/components/layout/LoadState"
import { Page } from "@/components/layout/Page"
import { MemoryPage } from "@/components/memory/MemoryPage"
import { ProactivePage } from "@/components/proactive/ProactivePage"
import { SettingsPage } from "@/components/settings/SettingsPage"
import { QuotaBanner } from "@/components/sources/QuotaBanner"
import { SourcesPage } from "@/components/sources/SourcesPage"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { UsagePage } from "@/components/usage/UsagePage"
import type { MCPConfig } from "@/data/mcp-config"
import { draftFromTemplate, type Template } from "@/data/templates"
import { useDooai } from "@/hooks/use-dooai"
import { useSources } from "@/hooks/use-sources"
import { loadEmployees, loadSkills, type Employee, type EmployeeDraft, type EmployeePreset } from "@/lib/employees"
import { LOW_QUOTA, tightestBucket } from "@/lib/gateway"
import { useI18n } from "@/lib/i18n-context"
import { loadMCPConfigs, saveMCPConfigs } from "@/lib/mcp-storage"
import { useResource } from "@/lib/use-resource"

const TABS = ["employees", "sources", "usage", "settings"] as const
type Tab = (typeof TABS)[number]

export const AdminHome = () => {
  const { t } = useI18n()
  const [tab, setTab] = useState<Tab>("employees")
  const [picking, setPicking] = useState(false)
  const [mine, setMine] = useState<"proactive" | "memory" | null>(null)
  const [editing, setEditing] = useState<Employee | (EmployeeDraft & { preset: EmployeePreset }) | null>(null)

  const staff = useResource(loadEmployees)
  const skills = useResource(loadSkills)
  const mcps = useResource(loadMCPConfigs)
  const sources = useSources(staff.reload)
  const dooai = useDooai(sources)

  const bucket = tightestBucket(dooai.overview)
  const low = bucket && bucket.remaining_ratio < LOW_QUOTA ? bucket : null

  const saveMcps = async (next: MCPConfig[]) => {
    await saveMCPConfigs(next)
    mcps.setData(next)
    // 每个 MCP 是一项技能
    void skills.reload()
  }

  const putEmployee = (employee: Employee) =>
    staff.setData((current) => {
      if (!current) return current
      const exists = current.employees.some((item) => item.userid === employee.userid)
      const employees = exists
        ? current.employees.map((item) => (item.userid === employee.userid ? employee : item))
        : [...current.employees, employee]
      return { ...current, employees }
    })

  const create = (template: Template) => {
    setPicking(false)
    setEditing(draftFromTemplate(template, staff.data?.models ?? [], t))
  }

  if (editing && staff.data) {
    return (
      <EmployeeEditor
        initial={editing}
        models={staff.data.models}
        skills={skills}
        mcps={mcps.data}
        onClose={() => setEditing(null)}
        onSaved={(employee) => {
          putEmployee(employee)
          setEditing(null)
        }}
      />
    )
  }

  if (mine === "proactive") return <ProactivePage parent={t("tabs.settings")} onClose={() => setMine(null)} />
  if (mine === "memory") return <MemoryPage parent={t("tabs.settings")} onClose={() => setMine(null)} />

  const content = () => {
    if (!staff.data) return <LoadState error={staff.error} onRetry={staff.reload} />
    const { employees, models } = staff.data
    switch (tab) {
      case "employees":
        return (
          <EmployeeList
            employees={employees}
            skills={skills.data ?? []}
            onOpen={setEditing}
            onCreate={() => setPicking(true)}
            onChanged={putEmployee}
          />
        )
      case "sources":
        return <SourcesPage models={models} sources={sources} dooai={dooai} mcps={mcps.data} onSaveMcps={saveMcps} />
      case "usage":
        return <UsagePage employees={employees} />
      case "settings":
        return (
          <SettingsPage
            mcps={mcps}
            employees={employees}
            models={models}
            onSaveMcps={saveMcps}
            onOpenProactive={() => setMine("proactive")}
            onOpenMemory={() => setMine("memory")}
          />
        )
    }
  }

  return (
    <Page
      header={
        <>
          <div className="flex flex-col gap-2 md:h-capsule-height md:flex-row md:items-center md:gap-5 md:pr-capsule-inset">
            <h1 className="shrink-0 pr-capsule-inset text-xl font-semibold leading-capsule md:pr-0">{t("app.title")}</h1>
            <Tabs value={tab} onValueChange={(next) => setTab(next as Tab)} className="min-w-0 overflow-x-auto pr-capsule-side md:overflow-visible md:pr-0">
              <TabsList>
                {TABS.map((key) => (
                  <TabsTrigger key={key} value={key}>
                    {t(`tabs.${key}`)}
                    {key === "sources" && low && <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-warning" />}
                  </TabsTrigger>
                ))}
              </TabsList>
            </Tabs>
          </div>
          {low && <QuotaBanner bucket={low} dooai={dooai} />}
        </>
      }
    >
      {content()}
      <TemplatePicker open={picking} onClose={() => setPicking(false)} onPick={create} />
    </Page>
  )
}
