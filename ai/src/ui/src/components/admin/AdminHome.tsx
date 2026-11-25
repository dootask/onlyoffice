import { useState } from "react"
import { Plus } from "lucide-react"

import { EmployeeEditor } from "@/components/employee/EmployeeEditor"
import { EmployeeList } from "@/components/employee/EmployeeList"
import { TemplatePicker } from "@/components/employee/TemplatePicker"
import { HomeContent } from "@/components/home/HomeContent"
import { DrawerHost } from "@/components/layout/Drawer"
import { LoadState } from "@/components/layout/LoadState"
import { Page } from "@/components/layout/Page"
import { SettingsPage } from "@/components/settings/SettingsPage"
import { QuotaBanner } from "@/components/sources/QuotaBanner"
import { SourceDrawer } from "@/components/sources/SourceDrawer"
import { SourcesPage } from "@/components/sources/SourcesPage"
import { Button } from "@/components/ui/button"
import { UsagePage } from "@/components/usage/UsagePage"
import type { MCPConfig } from "@/data/mcp-config"
import type { SourceType } from "@/data/sources"
import { draftFromTemplate, type Template } from "@/data/templates"
import { useDooai } from "@/hooks/use-dooai"
import { useSources } from "@/hooks/use-sources"
import { useDrawer } from "@/lib/drawer-state"
import { loadEmployees, loadSkills, type Employee, type EmployeeDraft, type EmployeePreset } from "@/lib/employees"
import { LOW_QUOTA, tightestBucket } from "@/lib/gateway"
import { useI18n } from "@/lib/i18n-context"
import { loadMCPConfigs, saveMCPConfigs } from "@/lib/mcp-storage"
import { useResource } from "@/lib/use-resource"

const TABS = ["home", "employees", "sources", "usage", "settings"] as const
type Tab = (typeof TABS)[number]

export const AdminHome = () => {
  const { t } = useI18n()
  const [tab, setTab] = useState<Tab>("home")
  const [picking, setPicking] = useState(false)
  const source = useDrawer<SourceType>()
  const editor = useDrawer<Employee | (EmployeeDraft & { preset: EmployeePreset })>()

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
    editor.show(draftFromTemplate(template, staff.data?.models ?? [], t))
  }

  const content = () => {
    if (tab === "home") return <HomeContent />
    if (!staff.data) return <LoadState error={staff.error} onRetry={staff.reload} />
    const { employees, models } = staff.data
    switch (tab) {
      case "employees":
        return (
          <EmployeeList
            employees={employees}
            skills={skills.data ?? []}
            onOpen={editor.show}
            onCreate={() => setPicking(true)}
            onChanged={putEmployee}
          />
        )
      case "sources":
        return <SourcesPage models={models} sources={sources} dooai={dooai} onOpen={source.show} />
      case "usage":
        return <UsagePage employees={employees} />
      case "settings":
        return (
          <SettingsPage
            mcps={mcps}
            employees={employees}
            models={models}
            onSaveMcps={saveMcps}
          />
        )
    }
  }

  return (
    <Page
      title={t("app.title")}
      tabs={{
        value: tab,
        onChange: setTab,
        items: TABS.map((key) => ({ value: key, label: t(`tabs.${key}`), dot: key === "sources" && Boolean(low) })),
      }}
      toolbar={
        tab === "employees" &&
        staff.data && (
          <Button type="button" onClick={() => setPicking(true)}>
            <Plus />
            {t("employees.create")}
          </Button>
        )
      }
    >
      {low && <QuotaBanner bucket={low} dooai={dooai} />}
      {content()}
      <TemplatePicker open={picking} onClose={() => setPicking(false)} onPick={create} />
      <DrawerHost drawer={editor}>
        {(initial) => (
          <EmployeeEditor
            initial={initial}
            models={staff.data?.models ?? []}
            skills={skills}
            mcps={mcps.data}
            onClose={editor.close}
            onSaved={(employee) => {
              putEmployee(employee)
              editor.close()
            }}
          />
        )}
      </DrawerHost>
      <DrawerHost drawer={source}>
        {(type) => (
          <SourceDrawer
            type={type}
            sources={sources}
            dooai={dooai}
            mcps={mcps.data}
            onSaveMcps={saveMcps}
            onSelect={source.show}
            onClose={source.close}
          />
        )}
      </DrawerHost>
    </Page>
  )
}
