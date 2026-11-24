import type { ReactNode } from "react"
import { ArrowLeft } from "lucide-react"

import { useI18n } from "@/lib/i18n-context"
import { cn } from "@/lib/utils"

export interface PageTab<T extends string> {
  value: T
  label: string
  dot?: boolean
}

/**
 * 页面骨架：标题行和胶囊同一条中线（宽屏整页时胶囊在主程序页面标题的位置，标题就和「应用」「文件」页对齐）。
 * - 宽屏：标题 28px，页签是下划线样式，页签行右边放当前页签自己的操作（toolbar）；页面操作（actions）在标题行右边、胶囊左边
 * - 窄屏：标题和胶囊一行，页签是胶囊样式；toolbar 不显示（由内容自己放），actions 挪到底部
 * - 子页面传 onBack：标题前面一个圆形返回按钮，只显示当前页名称
 */
export const Page = <T extends string = string>({
  title,
  onBack,
  actions,
  tabs,
  toolbar,
  children,
}: {
  title: ReactNode
  onBack?: () => void
  actions?: ReactNode
  tabs?: { value: T; items: PageTab<T>[]; onChange: (value: T) => void }
  toolbar?: ReactNode
  children: ReactNode
}) => {
  const { t } = useI18n()
  return (
    <div className="flex h-dvh flex-col">
      {/* 右边不留内边距：capsule-inset 从页面右边算起，正好让出胶囊 */}
      <header className="shrink-0 pb-4 pl-capsule-side pt-capsule-top md:pb-5 md:pl-8">
        <div className="flex h-capsule-height min-w-0 items-center gap-3 pr-capsule-inset">
          {onBack && (
            <button
              type="button"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-fill-button text-foreground transition-colors hover:bg-fill-button-hover md:h-9 md:w-9"
              aria-label={t("common.back")}
              onClick={onBack}
            >
              <ArrowLeft className="h-[18px] w-[18px]" />
            </button>
          )}
          <h1
            className={cn(
              "min-w-0 flex-1 truncate md:text-[28px] md:font-semibold md:leading-[42px]",
              onBack ? "text-xl font-semibold" : "text-2xl font-bold",
            )}
          >
            {title}
          </h1>
          {actions && <div className="hidden shrink-0 items-center gap-2 md:flex">{actions}</div>}
        </div>
        {tabs && (
          <div className="-ml-capsule-side mt-4 flex items-center gap-2 px-capsule-side md:ml-0 md:mt-7 md:gap-7 md:pl-0 md:pr-8">
            <div role="tablist" className="flex min-w-0 gap-2 overflow-x-auto md:gap-7">
              {tabs.items.map((tab) => {
                const active = tab.value === tabs.value
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={cn(
                      "relative flex h-9 shrink-0 items-center rounded-full px-4 text-sm transition-colors",
                      "md:h-auto md:rounded-none md:px-0.5 md:pb-2 md:pt-1 md:text-[15px] md:hover:bg-transparent",
                      active
                        ? "bg-fill text-foreground md:bg-transparent md:after:absolute md:after:inset-x-0 md:after:bottom-0 md:after:h-0.5 md:after:rounded-full md:after:bg-primary"
                        : "text-text-2 hover:bg-fill-hover hover:text-foreground",
                    )}
                    onClick={() => tabs.onChange(tab.value)}
                  >
                    {tab.label}
                    {tab.dot && <span className="ml-1.5 h-1.5 w-1.5 rounded-full bg-warning" />}
                  </button>
                )
              })}
            </div>
            {toolbar && <div className="ml-auto hidden shrink-0 items-center gap-2 md:flex">{toolbar}</div>}
          </div>
        )}
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto px-capsule-side pb-safe-bottom md:px-8">
        <div className="pb-2 md:pb-6">{children}</div>
      </main>
      {actions && (
        <footer className="flex shrink-0 justify-end gap-3 px-capsule-side pb-safe-bottom pt-3 md:hidden">{actions}</footer>
      )}
    </div>
  )
}
