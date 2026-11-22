import { ArrowLeft, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import { SheetTitle } from "@/components/ui/sheet"
import { useI18n } from "@/lib/i18n-context"

/** 抽屉标题行：关闭在标题左边，宽屏是 ✕，窄屏是返回箭头 */
export const SheetBar = ({ title, onClose }: { title: string; onClose: () => void }) => {
  const { t } = useI18n()
  return (
    <div className="flex min-w-0 items-center gap-1">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="-ml-2 h-capsule-height shrink-0"
        aria-label={t("common.close")}
        onClick={onClose}
      >
        <ArrowLeft className="md:hidden" />
        <X className="hidden md:block" />
      </Button>
      <SheetTitle className="min-w-0 flex-1">{title}</SheetTitle>
    </div>
  )
}
