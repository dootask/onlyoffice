import { useState } from "react"
import { Search } from "lucide-react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useBackLayer } from "@/lib/back-stack"
import { useI18n } from "@/lib/i18n-context"
import type { ModelOption } from "@/lib/models"

const BRANDS = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  gemini: "Gemini",
  minimax: "MiniMax",
  kimi: "Kimi",
  deepseek: "DeepSeek",
  meta: "Meta",
  mistral: "Mistral",
} as const

type Vendor = keyof typeof BRANDS | "qwen" | "zhipu" | "doubao" | "other"

// 按模型 ID 里的字样归类，先匹配的优先
const VENDORS: [Vendor, string[]][] = [
  ["openai", ["gpt", "o1", "o3", "o4", "dall-e", "whisper", "text-embedding"]],
  ["anthropic", ["claude"]],
  ["gemini", ["gemini"]],
  ["minimax", ["minimax"]],
  ["kimi", ["kimi", "moonshot"]],
  ["qwen", ["qwen", "qwq"]],
  ["doubao", ["doubao", "seedream", "seedance"]],
  ["deepseek", ["deepseek"]],
  ["zhipu", ["glm"]],
  ["meta", ["llama"]],
  ["mistral", ["mistral"]],
]

const vendorOf = (id: string): Vendor => {
  const text = id.toLowerCase()
  return VENDORS.find(([, words]) => words.some((word) => text.includes(word)))?.[0] ?? "other"
}

interface Props {
  models: ModelOption[]
  existing: Set<string>
  onClose: () => void
  onConfirm: (models: ModelOption[]) => void
}

export const FetchModelsDialog = ({ models, existing, onClose, onConfirm }: Props) => {
  const { t } = useI18n()
  const selectable = models.filter((model) => !existing.has(model.value)).map((model) => model.value)
  const [selected, setSelected] = useState(() => new Set(selectable))
  const [search, setSearch] = useState("")
  const [openGroups, setOpenGroups] = useState<string[]>(() => {
    const vendors = [...new Set(models.map((model) => vendorOf(model.value)))]
    return vendors.length === 1 ? vendors : []
  })
  useBackLayer(true, onClose)

  const vendorName = (vendor: Vendor) =>
    vendor === "qwen" || vendor === "zhipu" || vendor === "doubao" || vendor === "other"
      ? t(`picker.vendor.${vendor}`)
      : BRANDS[vendor]

  const toggle = (values: string[], checked: boolean) =>
    setSelected((current) => {
      const next = new Set(current)
      values.forEach((value) => (checked ? next.add(value) : next.delete(value)))
      return next
    })

  const keyword = search.trim().toLowerCase()
  const groups = new Map<Vendor, ModelOption[]>()
  models
    .filter((model) => `${model.value} ${model.label}`.toLowerCase().includes(keyword))
    .forEach((model) => {
      const vendor = vendorOf(model.value)
      groups.set(vendor, [...(groups.get(vendor) ?? []), model])
    })
  const sorted = [...groups].sort(([a], [b]) =>
    a === "other" ? 1 : b === "other" ? -1 : vendorName(a).localeCompare(vendorName(b)),
  )

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="flex max-h-[min(80dvh,calc(100dvh-2rem-var(--overlay-top)-var(--safe-area-bottom)))] max-w-2xl flex-col gap-0 overflow-hidden p-0"
        onPointerDownOutside={(event) => event.preventDefault()}
      >
        <DialogHeader className="px-5 pb-3 pt-5">
          <div className="flex items-center justify-between gap-2">
            <DialogTitle>{t("picker.title")}</DialogTitle>
            <span className="text-sm text-text-2">{t("picker.total", { count: models.length })}</span>
          </div>
          <DialogDescription className="sr-only">{t("picker.description")}</DialogDescription>
        </DialogHeader>
        <div className="relative mx-5 mb-2">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-2" />
          <Input
            value={search}
            placeholder={t("picker.search")}
            className="pl-9 pointer-coarse:pl-9"
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-1">
          {!sorted.length && <p className="py-8 text-center text-sm text-text-2">{t("picker.empty")}</p>}
          <Accordion type="multiple" value={openGroups} onValueChange={setOpenGroups}>
            {sorted.map(([vendor, items]) => {
              const values = items.map((model) => model.value).filter((value) => !existing.has(value))
              const count = values.filter((value) => selected.has(value)).length
              return (
                <AccordionItem key={vendor} value={vendor}>
                  <div className="flex items-center gap-3">
                    <AccordionTrigger className="flex-1">
                      <span>
                        {vendorName(vendor)} ({items.length})
                      </span>
                    </AccordionTrigger>
                    <span className="text-xs text-text-2">
                      {count} / {values.length}
                    </span>
                    <Checkbox
                      checked={values.length > 0 && count === values.length}
                      indeterminate={count > 0 && count < values.length}
                      disabled={!values.length}
                      onCheckedChange={(checked) => toggle(values, checked)}
                    />
                  </div>
                  <AccordionContent>
                    <div className="grid grid-cols-1 gap-x-6 gap-y-2 pb-3 pl-6 sm:grid-cols-2">
                      {items.map(({ value }) => (
                        <Checkbox
                          key={value}
                          checked={existing.has(value) || selected.has(value)}
                          disabled={existing.has(value)}
                          onCheckedChange={(checked) => toggle([value], checked)}
                        >
                          <span className="break-all font-mono text-xs">{value}</span>
                          {existing.has(value) && (
                            <Badge variant="secondary" className="ml-2 font-normal">
                              {t("picker.existing")}
                            </Badge>
                          )}
                        </Checkbox>
                      ))}
                    </div>
                  </AccordionContent>
                </AccordionItem>
              )
            })}
          </Accordion>
        </div>
        <div className="flex items-center justify-between px-5 py-3 text-sm">
          <span className="text-text-2">{t("picker.selected", { count: selected.size, total: selectable.length })}</span>
          <Checkbox
            checked={selectable.length > 0 && selected.size === selectable.length}
            indeterminate={selected.size > 0 && selected.size < selectable.length}
            disabled={!selectable.length}
            onCheckedChange={(checked) => toggle(selectable, checked)}
          />
        </div>
        <DialogFooter className="px-5 pb-5 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            type="button"
            disabled={!selected.size}
            onClick={() => onConfirm(models.filter((model) => selected.has(model.value)))}
          >
            {t("picker.confirm", { count: selected.size })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
