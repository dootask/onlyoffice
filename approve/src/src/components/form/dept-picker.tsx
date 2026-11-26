import { useEffect, useMemo, useState } from 'react'
import { Check, Search } from 'lucide-react'
import { cn } from '#/lib/utils'
import { useT } from '#/lib/i18n/context'
import { useDepts } from '#/lib/use-depts'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { ScrollArea } from '#/components/ui/scroll-area'
import { Bone, ErrorBar, Loading } from '#/components/ui/misc'

/**
 * 选部门弹窗：按通讯录树缩进列出全部部门，可搜索。
 * 单选时点一下就选定关闭；多选勾完点确认。
 */
export function DeptPicker({
  open,
  onOpenChange,
  value,
  multiple,
  onPick,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  value: Array<number>
  multiple: boolean
  onPick: (ids: Array<number>) => void
}) {
  const t = useT()
  const { depts, failed } = useDepts(open)
  const [selected, setSelected] = useState<Array<number>>([])
  const [keyword, setKeyword] = useState('')

  useEffect(() => {
    if (!open) return
    setSelected(value)
    setKeyword('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const word = keyword.trim().toLowerCase()
  const list = useMemo(
    () =>
      word
        ? (depts ?? []).filter((d) => d.name.toLowerCase().includes(word))
        : (depts ?? []),
    [depts, word],
  )

  const choose = (id: number) => {
    if (!multiple) {
      onPick([id])
      onOpenChange(false)
      return
    }
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('form.dept.title')}</DialogTitle>
        </DialogHeader>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-text-3" />
          <Input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={t('form.dept.search')}
            className="pl-9"
          />
        </div>

        {failed ? (
          <ErrorBar message={t('form.dept.loadFailed')} />
        ) : !depts ? (
          <Loading className="space-y-1">
            {Array.from({ length: 6 }, (_, i) => (
              <Bone key={i} className="h-9 rounded-lg" />
            ))}
          </Loading>
        ) : list.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">
            {t(word ? 'form.dept.noMatch' : 'form.dept.empty')}
          </p>
        ) : (
          <ScrollArea className="-mx-2 max-h-[50vh]">
            <div className="space-y-0.5 px-2">
              {list.map((d) => {
                const checked = selected.includes(d.id)
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => choose(d.id)}
                    // 搜索时平铺，不按层级缩进
                    style={{ paddingLeft: 12 + (word ? 0 : d.level) * 20 }}
                    className={cn(
                      'flex h-9 w-full items-center gap-3 rounded-lg pr-3 text-left text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset pointer-coarse:h-11',
                      checked ? 'bg-primary-soft' : 'hover:bg-fill',
                    )}
                  >
                    {multiple ? (
                      <span
                        className={cn(
                          'flex size-4 shrink-0 items-center justify-center rounded border',
                          checked
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-fill-strong bg-surface',
                        )}
                      >
                        {checked ? <Check className="size-3" /> : null}
                      </span>
                    ) : null}
                    <span className="min-w-0 flex-1 truncate">{d.name}</span>
                    {!multiple && checked ? (
                      <Check className="size-4 shrink-0 text-primary" />
                    ) : null}
                  </button>
                )
              })}
            </div>
          </ScrollArea>
        )}

        {multiple ? (
          <DialogFooter className="items-center">
            <span className="mr-auto text-sm text-text-3 max-sm:hidden">
              {t('form.dept.selected', { n: selected.length })}
            </span>
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              onClick={() => {
                onPick(selected)
                onOpenChange(false)
              }}
            >
              {t('common.confirm')}
            </Button>
          </DialogFooter>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
