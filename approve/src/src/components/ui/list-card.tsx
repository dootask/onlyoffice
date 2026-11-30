import { Ellipsis } from 'lucide-react'
import type { KeyboardEvent, ReactNode, SyntheticEvent } from 'react'
import { cn } from '#/lib/utils'
import { useT } from '#/lib/i18n/context'
import { Button } from '#/components/ui/button'
import { Bone, Loading } from '#/components/ui/misc'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'

// 窄屏（< 768）列表：表格换成一条一张色块卡片，宽屏仍是表格（调用方给表格套 max-md:hidden）。
// 卡片两行：第一行主标题 + 状态（+ ⋯ 菜单），第二行次要信息，放不下就截断。

/** 卡片列表容器，只在窄屏显示 */
export function CardList({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-2 md:hidden">{children}</div>
}

/** 一张卡片；给 onOpen 时整张可点（回车 / 空格同样打开） */
export function ListCard({
  onOpen,
  children,
}: {
  onOpen?: () => void
  children: ReactNode
}) {
  if (!onOpen)
    return <div className="rounded-2xl bg-block px-4 py-3.5">{children}</div>
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      onOpen()
    }
  }
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={onKeyDown}
      className="cursor-pointer rounded-2xl bg-block px-4 py-3.5 outline-none hover:bg-block-hover focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      {children}
    </div>
  )
}

/** 卡片第一行：主标题 + 右侧状态 / 菜单 */
export function CardTitleRow({ children }: { children: ReactNode }) {
  return <div className="flex min-h-6 items-center gap-2">{children}</div>
}

/** 卡片第二行：次要信息，小字次要色 */
export function CardMetaRow({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) {
  return (
    <div
      className={cn(
        'mt-1.5 flex min-h-6 items-center gap-2 text-xs text-text-3',
        className,
      )}
    >
      {children}
    </div>
  )
}

const stop = (e: SyntheticEvent) => e.stopPropagation()

/** 卡片右侧「⋯」操作菜单；菜单里的点击不会冒泡成打开卡片 */
export function CardMenu({ children }: { children: ReactNode }) {
  const t = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('ui.moreActions')}
          className="-my-2 -mr-2 shrink-0 text-text-2"
          onClick={stop}
          onKeyDown={stop}
        >
          <Ellipsis className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={stop} onKeyDown={stop}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** 卡片列表骨架：和真卡片同样两行高度 */
export function CardListSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <Loading className="flex flex-col gap-2 md:hidden">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="rounded-2xl bg-block px-4 py-3.5">
          <CardTitleRow>
            <Bone className="h-4 w-40" />
            <Bone className="ml-auto h-[22px] w-12 rounded-full" />
          </CardTitleRow>
          <CardMetaRow>
            <Bone className="h-3 w-48" />
          </CardMetaRow>
        </div>
      ))}
    </Loading>
  )
}
