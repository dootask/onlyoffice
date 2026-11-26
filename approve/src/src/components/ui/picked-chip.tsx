import { Plus, X } from 'lucide-react'
import { cn } from '#/lib/utils'
import { useT } from '#/lib/i18n/context'
import { Button } from '#/components/ui/button'

/** 已选人员/部门的小卡片，和 PickButton（Button size=sm）一样高 */
export function PickedChip({
  icon,
  label,
  onRemove,
}: {
  icon: React.ReactNode
  label: string
  onRemove?: () => void
}) {
  const t = useT()
  return (
    <span className="inline-flex h-7 items-center gap-1.5 rounded-md bg-fill-button pl-1 text-xs text-foreground pointer-coarse:h-9 pointer-coarse:rounded-lg">
      {icon}
      <span className={cn('max-w-32 truncate', onRemove ? '-mr-0.5' : 'pr-2')}>
        {label}
      </span>
      {onRemove ? (
        <button
          type="button"
          aria-label={t('form.remove')}
          onClick={onRemove}
          className="mr-1 flex size-5 items-center justify-center rounded text-text-3 outline-none hover:bg-fill-button-hover hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
        >
          <X className="size-3" />
        </button>
      ) : null}
    </span>
  )
}

/** 「选择」按钮，跟在已选卡片后面 */
export function PickButton({
  label,
  onClick,
}: {
  label: string
  onClick: () => void
}) {
  return (
    <Button variant="outline" size="sm" onClick={onClick}>
      <Plus className="size-3.5" /> {label}
    </Button>
  )
}
