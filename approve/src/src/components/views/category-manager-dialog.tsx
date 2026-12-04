import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus, Trash2 } from 'lucide-react'
import { api, ApiError } from '#/lib/api'
import { categoryDisplayName } from '#/lib/categories'
import { updateCategoriesCache, useCategories } from '#/lib/use-categories'
import { useT } from '#/lib/i18n/context'
import { Badge } from '#/components/ui/badge'
import { Button } from '#/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '#/components/ui/dialog'
import { Input } from '#/components/ui/input'
import { ScrollArea } from '#/components/ui/scroll-area'
import { ErrorBar } from '#/components/ui/misc'
import type { CategoryItem } from '#/lib/types'

interface DraftCategory {
  key: string
  code?: string
  name: string
}

let seq = 0

/** 管理员自定义模板分类大栏（重命名 / 新增 / 排序 / 删除）。 */
export function CategoryManagerDialog({
  open,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSaved?: () => void
}) {
  const t = useT()
  const { categories, refresh } = useCategories()
  const [drafts, setDrafts] = useState<Array<DraftCategory>>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setError(null)
    setDrafts(
      categories.map((c) => ({
        key: c.code,
        code: c.code,
        name: categoryDisplayName(c, t),
      })),
    )
    refresh()
      .then((latest) => {
        setDrafts(
          latest.map((c) => ({
            key: c.code,
            code: c.code,
            name: categoryDisplayName(c, t),
          })),
        )
      })
      .catch(() => {
        /* 保持当前缓存列表 */
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const updateName = (index: number, value: string) => {
    setDrafts((prev) =>
      prev.map((item, i) => (i === index ? { ...item, name: value } : item)),
    )
  }

  const move = (index: number, delta: -1 | 1) => {
    const target = index + delta
    if (target < 0 || target >= drafts.length) return
    setDrafts((prev) => {
      const next = [...prev]
      const [picked] = next.splice(index, 1)
      next.splice(target, 0, picked)
      return next
    })
  }

  const remove = (index: number) => {
    setDrafts((prev) => prev.filter((_, i) => i !== index))
  }

  const add = () => {
    setDrafts((prev) => [
      ...prev,
      { key: `new_${++seq}`, name: '' },
    ])
  }

  const save = async () => {
    const trimmed = drafts.map((d) => ({ ...d, name: d.name.trim() }))
    if (trimmed.some((d) => !d.name)) {
      setError(t('tpl.cat.nameRequired'))
      return
    }
    const seen = new Set<string>()
    for (const d of trimmed) {
      const lower = d.name.toLowerCase()
      if (seen.has(lower)) {
        setError(t('tpl.cat.duplicate'))
        return
      }
      seen.add(lower)
    }

    setBusy(true)
    setError(null)
    try {
      const res = await api<{ items: Array<CategoryItem> }>(
        '/admin/categories',
        {
          method: 'PUT',
          json: {
            items: trimmed.map((d) => ({
              code: d.code,
              name: d.name,
            })),
          },
        },
      )
      updateCategoriesCache(res.items)
      onOpenChange(false)
      onSaved?.()
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('tpl.cat.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!busy) onOpenChange(v)
      }}
    >
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('tpl.cat.title')}</DialogTitle>
          <DialogDescription>{t('tpl.cat.desc')}</DialogDescription>
        </DialogHeader>

        <ScrollArea className="max-h-[55vh] pr-3">
          <div className="space-y-2 py-1">
            {drafts.map((item, idx) => {
              const isOther = item.code === 'other'
              return (
                <div key={item.key} className="flex items-center gap-1.5">
                  <Input
                    value={item.name}
                    maxLength={30}
                    disabled={busy}
                    placeholder={t('tpl.cat.placeholder')}
                    onChange={(e) => updateName(idx, e.target.value)}
                    className="flex-1"
                  />
                  {isOther ? (
                    <Badge variant="secondary" className="shrink-0">
                      {t('tpl.cat.fallbackBadge')}
                    </Badge>
                  ) : null}
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0"
                    disabled={busy || idx === 0}
                    aria-label={t('tpl.cat.moveUp')}
                    onClick={() => move(idx, -1)}
                  >
                    <ArrowUp className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0"
                    disabled={busy || idx === drafts.length - 1}
                    aria-label={t('tpl.cat.moveDown')}
                    onClick={() => move(idx, 1)}
                  >
                    <ArrowDown className="size-4" />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0 text-destructive hover:text-destructive disabled:opacity-30"
                    disabled={busy || isOther}
                    aria-label={t('tpl.cat.delete')}
                    onClick={() => remove(idx)}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </div>
              )
            })}
          </div>
        </ScrollArea>

        <Button
          type="button"
          variant="outline"
          size="sm"
          className="w-fit"
          disabled={busy || drafts.length >= 50}
          onClick={add}
        >
          <Plus className="size-4" />
          {t('tpl.cat.add')}
        </Button>

        {error ? <ErrorBar message={error} /> : null}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => onOpenChange(false)}
          >
            {t('common.cancel')}
          </Button>
          <Button type="button" disabled={busy} onClick={save}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : null}
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
