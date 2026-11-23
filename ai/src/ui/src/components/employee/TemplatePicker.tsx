import { Bot, FileText, FolderKanban } from "lucide-react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { TEMPLATES, type Template } from "@/data/templates"
import { useBackLayer } from "@/lib/back-stack"
import { useI18n } from "@/lib/i18n-context"

const ICONS = { "": Bot, project: FolderKanban, researcher: FileText } as const

interface Props {
  open: boolean
  onClose: () => void
  onPick: (template: Template) => void
}

export const TemplatePicker = ({ open, onClose, onPick }: Props) => {
  const { t } = useI18n()
  useBackLayer(open, onClose)

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("template.title")}</DialogTitle>
          <DialogDescription>{t("template.description")}</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {[...TEMPLATES].reverse().map((template) => {
            const Icon = ICONS[template.preset]
            return (
              <button
                key={template.preset}
                type="button"
                className="flex w-full items-center gap-3 rounded-lg bg-fill p-3 text-left hover:bg-fill-button"
                onClick={() => onPick(template)}
              >
                <Icon className="h-5 w-5 shrink-0 text-text-2" />
                <span className="min-w-0">
                  <span className="block text-sm font-medium">{t(template.name)}</span>
                  <span className="mt-0.5 block text-xs text-text-2">{t(template.intro)}</span>
                </span>
              </button>
            )
          })}
        </div>
      </DialogContent>
    </Dialog>
  )
}
