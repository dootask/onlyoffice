import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

export const Section = ({
  title,
  hint,
  action,
  className,
  headerClassName,
  children,
}: {
  title?: ReactNode
  hint?: ReactNode
  action?: ReactNode
  className?: string
  headerClassName?: string
  children: ReactNode
}) => (
  <section className={cn("space-y-2.5", className)}>
    {(title || action) && (
      <div className={cn("flex min-h-8 flex-wrap items-center justify-between gap-x-3 gap-y-1", headerClassName)}>
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <h2 className="text-[15px] font-medium">{title}</h2>
          {hint && <span className="text-xs text-text-3">{hint}</span>}
        </div>
        {action}
      </div>
    )}
    {children}
  </section>
)

export const Rows = ({ children }: { children: ReactNode }) => (
  <div className="divide-y divide-separator rounded-md bg-block px-4">{children}</div>
)

/** 一行：标题和说明在左，控件在右；stack 时窄屏控件换到下一行 */
export const Row = ({
  title,
  hint,
  stack,
  children,
}: {
  title: ReactNode
  hint?: ReactNode
  stack?: boolean
  children?: ReactNode
}) => (
  <div
    className={cn(
      "flex min-h-14 justify-between gap-x-4 gap-y-2 py-3",
      stack ? "flex-col sm:flex-row sm:items-center" : "items-center",
    )}
  >
    <div className="min-w-0">
      <div className="text-sm">{title}</div>
      {hint && <div className="mt-0.5 text-xs text-text-2">{hint}</div>}
    </div>
    {children && <div className={cn("flex items-center gap-2", stack ? "min-w-0" : "shrink-0")}>{children}</div>}
  </div>
)
