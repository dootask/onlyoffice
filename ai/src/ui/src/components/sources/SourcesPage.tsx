import { ChevronRight } from "lucide-react"

import { DooAICard } from "./DooAICard"
import { LoadState } from "@/components/layout/LoadState"
import { Section } from "@/components/layout/Section"
import { Badge } from "@/components/ui/badge"
import { sourceAvatar, sourceName, SOURCES, type SourceType } from "@/data/sources"
import type { Dooai } from "@/hooks/use-dooai"
import type { Sources } from "@/hooks/use-sources"
import type { EnabledModel } from "@/lib/employees"
import { useI18n } from "@/lib/i18n-context"

const OTHERS_PREVIEW = 4

interface Props {
  /** 哪些来源已启用以主程序算出来的为准 */
  models: EnabledModel[]
  sources: Sources
  dooai: Dooai
  onOpen: (type: SourceType) => void
}

export const SourcesPage = ({ models, sources, dooai, onOpen }: Props) => {
  const { t, lang } = useI18n()

  if (!sources.saved) return <LoadState error={sources.error} onRetry={sources.load} />

  const count = (type: SourceType) => models.filter((model) => model.type === type).length
  const ownKey = SOURCES.filter((source) => source.type !== "dooai")
  const enabled = ownKey.filter((source) => count(source.type))
  const others = ownKey.filter((source) => !count(source.type))

  return (
    <div className="space-y-6">
      <DooAICard dooai={dooai} onSettings={() => onOpen("dooai")} />
      <Section title={t("sources.ownKey")}>
        <div className="divide-y divide-separator rounded-md bg-block px-4">
          {enabled.map(({ type }) => (
            <button key={type} type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={() => onOpen(type)}>
              <img src={sourceAvatar(type)} alt="" className="h-8 w-8 shrink-0 rounded-full bg-fill" />
              <span className="min-w-0 flex-1 truncate text-sm">{sourceName(type, lang)}</span>
              <Badge>{t("sources.enabled")}</Badge>
              <span className="shrink-0 text-xs text-text-3">{t("sources.modelCount", { count: count(type) })}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-text-3" />
            </button>
          ))}
          {others.length > 0 && (
            <button type="button" className="flex w-full items-center gap-3 py-3 text-left" onClick={() => onOpen(others[0].type)}>
              <span className="min-w-0 flex-1">
                <span className="block text-sm">{t("sources.othersTitle", { count: others.length })}</span>
                <span className="mt-0.5 block text-xs text-text-2">
                  {t("sources.othersHint", {
                    names: others
                      .slice(0, OTHERS_PREVIEW)
                      .map(({ type }) => sourceName(type, lang))
                      .join(lang === "zh" ? "、" : ", "),
                  })}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-text-3" />
            </button>
          )}
        </div>
      </Section>
    </div>
  )
}
