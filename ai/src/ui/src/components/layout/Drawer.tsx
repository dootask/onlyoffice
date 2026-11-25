import { useContext, useEffect, type ReactNode } from "react"
import { ChevronLeft, X } from "lucide-react"

import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useBackLayer } from "@/lib/back-stack"
import { DrawerPresence, type DrawerState } from "@/lib/drawer-state"
import { holdDrawerCapsule } from "@/lib/host-layout"
import { useI18n } from "@/lib/i18n-context"
import { cn } from "@/lib/utils"

/** 有内容时渲染 children，里面的 Drawer 跟着 drawer.open 开关、播完关闭动画再卸载 */
export const DrawerHost = <T,>({ drawer, children }: { drawer: DrawerState<T>; children: (value: T) => ReactNode }) =>
  drawer.content && (
    <DrawerPresence.Provider value={{ open: drawer.open, onClosed: drawer.clear }}>
      {children(drawer.content.value)}
    </DrawerPresence.Provider>
  )

/**
 * 首页以外的内容都放抽屉：宽屏从右边滑出的面板（背后的页面保持原样），窄屏占满屏幕当作下一页。
 * - 放在 DrawerHost 里用，开关和关闭动画由它管
 * - 关闭在标题左边（右上角是 DooTask 的胶囊）：窄屏是返回箭头，宽屏是 ✕
 * - 点遮罩、Esc、手机返回、关闭按钮都走 onClose，有未保存的修改由调用方确认
 * - footer 靠右排，左边的按钮（删除等）自己加 mr-auto
 */
export const Drawer = ({
  title,
  description,
  onClose,
  footer,
  className,
  children,
}: {
  title: ReactNode
  description?: ReactNode
  onClose: () => void
  footer?: ReactNode
  className?: string
  children: ReactNode
}) => {
  const { t } = useI18n()
  const { open, onClosed } = useContext(DrawerPresence)
  useBackLayer(open, onClose)
  // 宽屏开着时胶囊移到标题行，开始关闭就移回去
  useEffect(() => (open ? holdDrawerCapsule() : undefined), [open])
  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent
        className={className}
        onAnimationEnd={(event) => {
          if (!open && event.target === event.currentTarget) onClosed()
        }}
      >
        <SheetHeader>
          {/* 行高固定为胶囊高度，按钮比它高也不撑开，标题和胶囊同一条中线 */}
          <div className="flex h-capsule-height min-w-0 items-center gap-1">
            <button
              type="button"
              className="-ml-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-foreground/80 transition-colors hover:bg-fill-hover"
              aria-label={t("common.close")}
              onClick={onClose}
            >
              <ChevronLeft className="h-6 w-6 md:hidden" />
              <X className="hidden h-5 w-5 md:block" />
            </button>
            <SheetTitle className="min-w-0 flex-1">{title}</SheetTitle>
          </div>
          {description && <SheetDescription>{description}</SheetDescription>}
        </SheetHeader>
        <div className={cn("min-h-0 flex-1 overflow-y-auto px-drawer pt-2", footer ? "pb-6" : "pb-safe-bottom")}>
          {children}
        </div>
        {footer && <SheetFooter>{footer}</SheetFooter>}
      </SheetContent>
    </Sheet>
  )
}
