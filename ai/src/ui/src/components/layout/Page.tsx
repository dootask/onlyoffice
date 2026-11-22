import type { ReactNode } from "react"

/** 页头避开胶囊，内容区自己滚动 */
export const Page = ({
  header,
  footer,
  children,
}: {
  header: ReactNode
  footer?: ReactNode
  children: ReactNode
}) => (
  <div className="flex h-dvh flex-col">
    <header className="shrink-0 pb-3 pl-capsule-side pt-capsule-top md:pl-4 lg:pl-7">{header}</header>
    <main className="min-h-0 flex-1 overflow-y-auto px-capsule-side pb-safe-bottom md:px-4 lg:px-7">{children}</main>
    {footer && (
      <footer className="flex shrink-0 justify-end gap-3 px-capsule-side pb-safe-bottom pt-3 md:px-4 lg:px-7">
        {footer}
      </footer>
    )}
  </div>
)
