import { useState } from "react"
import { ChevronRight, MessageCircle, Sparkles } from "lucide-react"
import { openAI, openDialogWithUser } from "@dootask/tools"

import { EmployeeAvatar } from "@/components/layout/EmployeeAvatar"
import { LoadState } from "@/components/layout/LoadState"
import { Page } from "@/components/layout/Page"
import { Rows, Section } from "@/components/layout/Section"
import { MemoryPage } from "@/components/memory/MemoryPage"
import { ProactivePage } from "@/components/proactive/ProactivePage"
import { FloatButtonRow } from "@/components/settings/FloatButtonRow"
import { Button } from "@/components/ui/button"
import { loadAvailableEmployees, type MemberEmployee } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"
import { useResource } from "@/lib/use-resource"

const PROMPTS = ["due", "weekly", "summarize", "split", "file", "overdue", "repeat", "minutes"] as const

const SHORTCUT = /Mac|iP/.test(navigator.platform) ? "⌘ I" : "Ctrl I"

export const MemberHome = () => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const { data, error, reload } = useResource(loadAvailableEmployees)
  const [page, setPage] = useState<"proactive" | "memory" | null>(null)

  const todayText = ({ today }: MemberEmployee) =>
    today.limit > 0
      ? t(today.left > 0 ? "home.todayLeft" : "home.todayOut", { left: today.left, limit: today.limit })
      : ""

  const run = (action: Promise<void>) => action.catch((reason) => showError(reason, t("common.error")))

  const assistant = data?.find((employee) => employee.preset === "assistant")
  const others = data?.filter((employee) => employee !== assistant) ?? []

  if (page === "proactive") return <ProactivePage parent={t("app.title")} onClose={() => setPage(null)} />
  if (page === "memory") return <MemoryPage parent={t("app.title")} onClose={() => setPage(null)} />

  return (
    <Page header={<h1 className="truncate pr-capsule-inset text-xl font-semibold leading-capsule">{t("app.title")}</h1>}>
      {!data ? (
        <LoadState error={error} onRetry={reload} />
      ) : (
        <div className="mx-auto max-w-3xl space-y-6 pb-2">
          <div className="rounded-2xl bg-block px-4 pb-1 pt-4">
            <div className="flex flex-wrap items-center gap-3">
              <EmployeeAvatar src={assistant?.avatar ?? ""} className="h-14 w-14" />
              <div className="min-w-48 flex-1">
                <div className="text-base font-semibold">{assistant?.name ?? t("home.assistantName")}</div>
                <p className="mt-1 text-sm text-text-2">
                  {assistant ? assistant.intro || t("home.assistantIntro") : t("home.noAssistant")}
                </p>
                {assistant && todayText(assistant) && (
                  <p className="mt-1 text-xs tabular-nums text-text-3">{todayText(assistant)}</p>
                )}
              </div>
              {assistant && (
                <Button type="button" onClick={() => void run(openAI())}>
                  <Sparkles />
                  {t("home.open")}
                  <kbd className="ml-1 hidden font-sans text-xs opacity-70 md:inline">{SHORTCUT}</kbd>
                </Button>
              )}
            </div>
            <div className="mt-3 border-t border-separator">
              <FloatButtonRow />
            </div>
          </div>

          {assistant && (
            <Section title={t("home.tryTitle")}>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {PROMPTS.map((key) => {
                  const prompt = t(`home.prompts.${key}`)
                  return (
                    <button
                      key={key}
                      type="button"
                      className="rounded-lg bg-block px-3 py-2.5 text-left text-sm hover:bg-fill"
                      // 只填进输入框：句子里有「市场部」这类要先改的占位
                      onClick={() => void run(openAI({ prompt, send: false }))}
                    >
                      {prompt}
                    </button>
                  )
                })}
              </div>
            </Section>
          )}

          {assistant && (
            <Rows>
              {(["proactive", "memory"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  className="flex min-h-14 w-full items-center gap-3 py-3 text-left"
                  onClick={() => setPage(key)}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm">{t(`home.${key}`)}</span>
                    <span className="mt-0.5 block text-xs text-text-2">{t(`home.${key}Hint`)}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-text-3" />
                </button>
              ))}
            </Rows>
          )}

          {others.length > 0 && (
            <Section title={t("home.others")} hint={t("home.othersHint")}>
              <Rows>
                {others.map((employee) => {
                  const { userid, name, avatar, intro } = employee
                  const today = todayText(employee)
                  return (
                    <div key={userid} className="flex items-center gap-3 py-3">
                      <EmployeeAvatar src={avatar} className="h-10 w-10" />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm">{name}</div>
                        <div className="mt-0.5 line-clamp-2 text-xs text-text-2">{intro}</div>
                        {today && <div className="mt-0.5 text-xs tabular-nums text-text-3">{today}</div>}
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => void run(openDialogWithUser(userid))}
                      >
                        <MessageCircle />
                        {t("home.chat")}
                      </Button>
                    </div>
                  )
                })}
              </Rows>
            </Section>
          )}
        </div>
      )}
    </Page>
  )
}
