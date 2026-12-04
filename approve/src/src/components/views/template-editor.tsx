import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { api, ApiError } from '#/lib/api'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import { EmojiPicker } from '#/components/ui/emoji-picker'
import { segmentClass, segmentListClass } from '#/components/ui/controls'
import {
  ErrorBar,
  FormSkeleton,
  Loading,
  SubPageBreadcrumb,
} from '#/components/ui/misc'
import { FormDesigner } from '#/components/designer/FormDesigner'
import { FlowDesigner } from '#/components/designer/FlowDesigner'
import { TemplateImportDialog } from '#/components/views/template-import-dialog'
import { validateFormSchema } from '#/lib/form/validate'
// 直接从纯模块 engine/flow 引入：经 engine 桶文件会牵入 engine.ts→lib/db（node:fs），
// 把服务端专用代码打进客户端 bundle，渲染设计器时报 "o is not a function"。
import { validateFlowTree } from '#/lib/engine/flow'
import { makeStart } from '#/lib/designer/utils'
import { categoryDisplayName, groupOf } from '#/lib/categories'
import { useCategories } from '#/lib/use-categories'
import { useT } from '#/lib/i18n/context'
import type { FormSchema } from '#/lib/form/types'
import type { FlowNode } from '#/lib/engine/flow'

interface DefDetail {
  id: number
  name: string
  category: string
  icon: string | null
  status: string
  sort_order?: number
  form_schema?: FormSchema
  flow_nodes?: FlowNode | null
}

type Tab = 'basic' | 'form' | 'flow'

export function TemplateEditor({ idParam }: { idParam: string }) {
  const t = useT()
  const navigate = useNavigate()
  const { categories } = useCategories()
  const isNew = idParam === 'new'
  const id = isNew ? null : Number(idParam)

  const [tab, setTab] = useState<Tab>('basic')
  const [name, setName] = useState('')
  const [icon, setIcon] = useState('')
  const [category, setCategory] = useState('other')
  const [sortOrder, setSortOrder] = useState('0')
  const [schema, setSchema] = useState<FormSchema>([])
  const [flow, setFlow] = useState<FlowNode>(() => makeStart(t))
  const [loading, setLoading] = useState(!isNew)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [importOpen, setImportOpen] = useState(false)

  useEffect(() => {
    if (isNew) return
    setLoading(true)
    api<DefDetail>(`/defs/${id}`)
      .then((d) => {
        setName(d.name)
        setIcon(d.icon ?? '')
        setCategory(d.category)
        setSortOrder(String(d.sort_order ?? 0))
        setSchema(d.form_schema ?? [])
        setFlow(d.flow_nodes ?? makeStart(t))
      })
      .catch((e) =>
        setError(
          e instanceof ApiError ? e.message : t('designer.tpl.loadFailed'),
        ),
      )
      .finally(() => setLoading(false))
  }, [id, isNew])

  const save = async () => {
    if (!name.trim()) {
      setError(t('designer.tpl.nameRequired'))
      setTab('basic')
      return
    }
    const fe = validateFormSchema(schema, t)
    if (fe) {
      setError(fe)
      setTab('form')
      return
    }
    const ne = validateFlowTree(flow, t)
    if (ne) {
      setError(ne)
      setTab('flow')
      return
    }
    setError(null)
    setSaving(true)
    const knownCodes = new Set(categories.map((c) => c.code))
    const normalizedCategory = groupOf(category, knownCodes)
    const parsedSort = Number.parseInt(sortOrder, 10)
    const body = {
      name: name.trim(),
      icon: icon.trim() || null,
      category: normalizedCategory,
      sort_order: Number.isFinite(parsedSort) ? parsedSort : 0,
      form_schema: schema,
      flow_nodes: flow,
    }
    try {
      if (isNew) {
        await api('/defs', { method: 'POST', json: body })
      } else {
        await api(`/defs/${id}`, { method: 'PUT', json: body })
      }
      navigate({ to: '/admin' })
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t('designer.tpl.saveFailed'))
      setSaving(false)
    }
  }

  const TABS: Array<{ key: Tab; label: string }> = [
    { key: 'basic', label: t('designer.tpl.tabBasic') },
    { key: 'form', label: t('designer.tpl.tabForm') },
    { key: 'flow', label: t('designer.tpl.tabFlow') },
  ]

  const actions = (
    <>
      <Button
        variant="outline"
        onClick={() => navigate({ to: '/admin' })}
        disabled={saving}
      >
        {t('common.cancel')}
      </Button>
      <Button onClick={save} disabled={saving || loading}>
        {saving ? t('designer.tpl.saving') : t('common.save')}
      </Button>
    </>
  )

  return (
    <div className="space-y-4">
      {/* 宽屏取消、保存放在标题行（和胶囊同一行），手机留在内容底部 */}
      <SubPageBreadcrumb
        parent="/admin"
        current={
          isNew ? t('designer.tpl.newTemplate') : t('designer.tpl.editTemplate')
        }
        actions={actions}
      />
      {error ? <ErrorBar message={error} /> : null}

      {/* 页签（操作按钮已移到底部浮动操作栏） */}
      <div className="flex min-w-0 items-center gap-3">
        <div className={segmentListClass}>
          {TABS.map((tb) => (
            <button
              key={tb.key}
              type="button"
              onClick={() => setTab(tb.key)}
              className={segmentClass(tab === tb.key)}
            >
              {tb.label}
            </button>
          ))}
        </div>
        {/* 模板导入：仅新建时出现；点击不切页签，而是弹出预设选择框。 */}
        {isNew ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setImportOpen(true)}
            className="ml-auto shrink-0 text-text-2"
          >
            {t('designer.tpl.tabImport')}
          </Button>
        ) : null}
      </div>

      {isNew ? (
        <TemplateImportDialog
          open={importOpen}
          onOpenChange={setImportOpen}
          onImported={() => navigate({ to: '/admin' })}
        />
      ) : null}

      {loading ? (
        <Loading className="max-w-md">
          <FormSkeleton fields={2} />
        </Loading>
      ) : tab === 'basic' ? (
        <div className="max-w-md space-y-4">
          <div className="space-y-1.5">
            <Label>{t('designer.tpl.templateName')}</Label>
            {/* 图标（emoji）放输入框前面，与名称合并成一行 */}
            <div className="flex items-center gap-2">
              <EmojiPicker value={icon} onChange={setIcon} />
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="flex-1"
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t('designer.tpl.category')}</Label>
            <Select
              value={groupOf(
                category,
                new Set(categories.map((c) => c.code)),
              )}
              onValueChange={setCategory}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categories.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {categoryDisplayName(c, t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tpl-sort-order">
              {t('designer.tpl.sortOrder')}
            </Label>
            <Input
              id="tpl-sort-order"
              type="number"
              step={1}
              value={sortOrder}
              onChange={(e) => setSortOrder(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              {t('designer.tpl.sortOrderHint')}
            </p>
          </div>
        </div>
      ) : null}

      {!loading && tab === 'form' ? (
        <FormDesigner value={schema} onChange={setSchema} />
      ) : null}

      {!loading && tab === 'flow' ? (
        <FlowDesigner value={flow} schema={schema} onChange={setFlow} />
      ) : null}

      {/* 手机的操作栏在内容底部 */}
      {loading ? null : (
        <div className="flex justify-end gap-2 md:hidden">{actions}</div>
      )}
    </div>
  )
}
