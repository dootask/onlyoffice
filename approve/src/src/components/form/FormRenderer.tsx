import * as React from 'react'
import { Building2, Loader2, Plus, Trash2, X } from 'lucide-react'
import { cn } from '#/lib/utils'
import { pillClass } from '#/components/ui/controls'
import { ApiError, uploadFile } from '#/lib/api'
import { previewImage } from '#/lib/dootask'
import { useT } from '#/lib/i18n/context'
import { Button } from '#/components/ui/button'
import { Input } from '#/components/ui/input'
import { Textarea } from '#/components/ui/textarea'
import { Label } from '#/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '#/components/ui/select'
import {
  DatePicker,
  DateRangePicker,
  DateTimePicker,
} from '#/components/ui/date-picker'
import { emptyTableRow } from '#/lib/form/validate'
import { pickUsers } from '#/lib/form/picker'
import { useUsers } from '#/lib/use-users'
import { useDepts } from '#/lib/use-depts'
import { UserAvatar, UserChip } from '#/components/ui/user-chip'
import { DeptPicker } from '#/components/form/dept-picker'
import { PickButton, PickedChip } from '#/components/ui/picked-chip'
import type {
  FieldDef,
  FieldOption,
  FileValue,
  FormErrors,
  FormSchema,
} from '#/lib/form/types'

// ────────────────────────────────────────────────────────────────────────
// 动态表单渲染器：按 FormSchema 渲染各字段类型。
// - value：受控表单值（key → 值）；onChange：整体回写新值对象。
// - readOnly：详情页/审批卡片只读展示。
// - errors：validateForm 产出的错误（key 同步，table 子字段用 `key[i].sub`）。
// 附件（file）选取后即经 /api/uploads 上传到主程序，回填 fileId。
// ────────────────────────────────────────────────────────────────────────

export interface FormRendererProps {
  schema: FormSchema
  value: Record<string, unknown>
  onChange?: (next: Record<string, unknown>) => void
  readOnly?: boolean
  errors?: FormErrors
  className?: string
}

export function FormRenderer({
  schema,
  value,
  onChange,
  readOnly = false,
  errors = {},
  className,
}: FormRendererProps) {
  const set = (key: string, v: unknown) => {
    if (readOnly || !onChange) return
    onChange({ ...value, [key]: v })
  }

  return (
    <div className={cn('space-y-4', className)}>
      {schema.map((field) => (
        <FieldRow
          key={field.key}
          field={field}
          value={value[field.key]}
          onChange={(v) => set(field.key, v)}
          readOnly={readOnly}
          errors={errors}
          errorKey={field.key}
        />
      ))}
    </div>
  )
}

interface FieldRowProps {
  field: FieldDef
  value: unknown
  onChange: (v: unknown) => void
  readOnly: boolean
  errors: FormErrors
  errorKey: string
}

function FieldRow({
  field,
  value,
  onChange,
  readOnly,
  errors,
  errorKey,
}: FieldRowProps) {
  if (field.type === 'desc') {
    return (
      <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
        {field.props?.text ?? field.label}
      </p>
    )
  }
  const err = errors[errorKey]
  return (
    <div className="space-y-1.5">
      <Label>
        {field.label}
        {field.required ? (
          <span className="ml-0.5 text-destructive">*</span>
        ) : null}
      </Label>
      <FieldControl
        field={field}
        value={value}
        onChange={onChange}
        readOnly={readOnly}
        errors={errors}
        errorKey={errorKey}
      />
      {field.hint ? (
        <p className="text-xs text-muted-foreground">{field.hint}</p>
      ) : null}
      {err ? <p className="text-xs text-destructive">{err}</p> : null}
    </div>
  )
}

function FieldControl({
  field,
  value,
  onChange,
  readOnly,
  errors,
  errorKey,
}: FieldRowProps) {
  const t = useT()
  const ph = field.props?.placeholder

  switch (field.type) {
    case 'text':
      return (
        <Input
          value={(value as string | undefined) ?? ''}
          placeholder={ph}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'textarea':
      return (
        <Textarea
          value={(value as string | undefined) ?? ''}
          placeholder={ph}
          rows={field.props?.rows}
          disabled={readOnly}
          onChange={(e) => onChange(e.target.value)}
        />
      )
    case 'number':
    case 'money':
      return (
        <div className="relative">
          {field.type === 'money' ? (
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">
              {field.props?.currency ?? '¥'}
            </span>
          ) : null}
          <Input
            type="number"
            className={field.type === 'money' ? 'pl-7' : undefined}
            value={(value as number | string | undefined) ?? ''}
            placeholder={ph}
            step={field.props?.step}
            disabled={readOnly}
            onChange={(e) =>
              onChange(e.target.value === '' ? '' : Number(e.target.value))
            }
          />
        </div>
      )
    case 'date':
      return (
        <DatePicker
          value={(value as string | undefined) ?? ''}
          disabled={readOnly}
          placeholder={ph}
          onChange={(v) => onChange(v)}
        />
      )
    case 'datetime':
      return (
        <DateTimePicker
          value={(value as string | undefined) ?? ''}
          disabled={readOnly}
          placeholder={ph}
          onChange={(v) => onChange(v)}
        />
      )
    case 'daterange':
      return (
        <DateRangePicker
          value={Array.isArray(value) ? (value as Array<string>) : ['', '']}
          disabled={readOnly}
          placeholder={ph}
          onChange={(v) => onChange(v)}
        />
      )
    case 'select': {
      const opts = field.options ?? []
      const cur =
        value === undefined || value === null || value === ''
          ? SELECT_NONE
          : String(value)
      return (
        <Select
          value={cur}
          disabled={readOnly}
          onValueChange={(v) =>
            onChange(v === SELECT_NONE ? '' : coerceOption(opts, v))
          }
        >
          <SelectTrigger
            className={cn('w-full', cur === SELECT_NONE && 'text-text-4')}
          >
            <SelectValue placeholder={ph ?? t('form.select.placeholder')} />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={SELECT_NONE}>
              {ph ?? t('form.select.placeholder')}
            </SelectItem>
            {opts.map((o) => (
              <SelectItem key={String(o.value)} value={String(o.value)}>
                {o.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    }
    case 'multiselect':
      return (
        <MultiSelectField
          options={field.options ?? []}
          value={Array.isArray(value) ? (value as Array<string | number>) : []}
          readOnly={readOnly}
          onChange={onChange}
        />
      )
    case 'user':
    case 'dept': {
      const Picker = field.type === 'user' ? UserField : DeptField
      return (
        <Picker
          value={Array.isArray(value) ? (value as Array<number>) : []}
          multiple={field.props?.multiple !== false}
          readOnly={readOnly}
          onChange={onChange}
        />
      )
    }
    case 'file':
      return (
        <FileField
          value={Array.isArray(value) ? (value as Array<FileValue>) : []}
          readOnly={readOnly}
          onChange={onChange}
        />
      )
    case 'table':
      return (
        <TableField
          field={field}
          value={
            Array.isArray(value)
              ? (value as Array<Record<string, unknown>>)
              : []
          }
          readOnly={readOnly}
          onChange={onChange}
          errors={errors}
          errorKey={errorKey}
        />
      )
    default:
      return null
  }
}

// Radix Select 的 value 不能是空串，用哨兵代表「未选/请选择」。
const SELECT_NONE = '__none__'

/** 把 select 的 string 值还原成 option 原始类型（数字保数字）。 */
function coerceOption(opts: Array<FieldOption>, raw: string): unknown {
  if (raw === '') return ''
  const hit = opts.find((o) => String(o.value) === raw)
  return hit ? hit.value : raw
}

// ───────────────────────── 多选 ─────────────────────────
function MultiSelectField({
  options,
  value,
  readOnly,
  onChange,
}: {
  options: Array<FieldOption>
  value: Array<string | number>
  readOnly: boolean
  onChange: (v: Array<string | number>) => void
}) {
  const toggle = (v: string | number) => {
    if (readOnly) return
    const has = value.some((x) => String(x) === String(v))
    onChange(has ? value.filter((x) => String(x) !== String(v)) : [...value, v])
  }
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const active = value.some((x) => String(x) === String(o.value))
        return (
          <button
            key={String(o.value)}
            type="button"
            disabled={readOnly}
            onClick={() => toggle(o.value)}
            className={pillClass(active)}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

// ───────────────────────── 人员/部门 ─────────────────────────
function UserField({
  value,
  multiple,
  readOnly,
  onChange,
}: {
  value: Array<number>
  multiple: boolean
  readOnly: boolean
  onChange: (v: Array<number>) => void
}) {
  const t = useT()
  const userOf = useUsers(value)
  const open = async () => {
    const r = await pickUsers({ value, multiple })
    if (r.status === 'picked') onChange(r.ids)
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((id) =>
        readOnly ? (
          <UserChip
            key={id}
            user={userOf(id)}
            card
            className="h-7 pr-1.5 text-sm pointer-coarse:h-9"
          />
        ) : (
          <PickedChip
            key={id}
            icon={<UserAvatar user={userOf(id)} className="size-5" />}
            label={userOf(id).nickname}
            onRemove={() => onChange(value.filter((x) => x !== id))}
          />
        ),
      )}
      {!readOnly ? (
        <PickButton label={t('form.user.pick')} onClick={open} />
      ) : value.length === 0 ? (
        <span className="text-sm text-muted-foreground">—</span>
      ) : null}
    </div>
  )
}

function DeptField({
  value,
  multiple,
  readOnly,
  onChange,
}: {
  value: Array<number>
  multiple: boolean
  readOnly: boolean
  onChange: (v: Array<number>) => void
}) {
  const t = useT()
  const [picking, setPicking] = React.useState(false)
  const { depts } = useDepts(value.length > 0 || picking)
  const nameOf = (id: number) =>
    depts?.find((d) => d.id === id)?.name ?? t('form.dept.fallback', { id })
  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((id) => (
        <PickedChip
          key={id}
          icon={
            <span className="flex size-5 items-center justify-center rounded bg-primary-soft text-primary">
              <Building2 className="size-3" />
            </span>
          }
          label={depts ? nameOf(id) : '…'}
          onRemove={
            readOnly ? undefined : () => onChange(value.filter((x) => x !== id))
          }
        />
      ))}
      {!readOnly ? (
        <>
          <PickButton
            label={t('form.user.pick')}
            onClick={() => setPicking(true)}
          />
          <DeptPicker
            open={picking}
            onOpenChange={setPicking}
            value={value}
            multiple={multiple}
            onPick={onChange}
          />
        </>
      ) : value.length === 0 ? (
        <span className="text-sm text-muted-foreground">—</span>
      ) : null}
    </div>
  )
}

/** 判断附件是否图片：优先看 mime，其次按扩展名兜底（兼容旧数据无 mime）。 */
function isImageFile(f: FileValue): boolean {
  if (f.mime && f.mime.startsWith('image/')) return true
  const s = (f.name || f.url || '').toLowerCase().split('?')[0]
  return /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/.test(s)
}

// ──────────── 附件（选取即上传到插件本地存储；图片显示缩略图、点击预览） ────────────
function FileField({
  value,
  readOnly,
  onChange,
}: {
  value: Array<FileValue>
  readOnly: boolean
  onChange: (v: Array<FileValue>) => void
}) {
  const t = useT()
  const [uploading, setUploading] = React.useState(0)
  const [error, setError] = React.useState<string | null>(null)
  // 用 ref 持有最新值，避免并发上传时基于过期闭包覆盖彼此结果。
  const valueRef = React.useRef(value)
  valueRef.current = value

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    e.target.value = ''
    if (files.length === 0) return
    setError(null)
    setUploading((n) => n + files.length)
    for (const f of files) {
      try {
        const up = await uploadFile(f)
        onChange([
          ...valueRef.current,
          { name: up.name, url: up.url, size: up.size, mime: up.mime },
        ])
      } catch (err) {
        setError(
          err instanceof ApiError
            ? err.message
            : t('form.upload.failed', { name: f.name }),
        )
      } finally {
        setUploading((n) => Math.max(0, n - 1))
      }
    }
  }

  const imageFiles = value.filter(isImageFile)
  const previewList = imageFiles.map((f) => f.url)
  // 仅一张图片且无其它附件时放大展示（最高 320px、最宽 100%）；否则用缩略图网格 + 文件行。
  const singleImage = value.length === 1 && imageFiles.length === 1

  return (
    <div className="space-y-2">
      {singleImage ? (
        <div className="group img-checkerboard relative inline-block max-w-full overflow-hidden rounded-md">
          <img
            src={imageFiles[0].url}
            alt={imageFiles[0].name}
            className="max-h-80 max-w-full cursor-zoom-in object-contain"
            onClick={() => previewImage(previewList, 0)}
          />
          {!readOnly ? (
            <button
              type="button"
              onClick={() => onChange([])}
              className="absolute right-0 top-0 hidden rounded-bl bg-black/60 p-0.5 text-white group-hover:block"
              aria-label={t('form.remove')}
            >
              <X className="size-3" />
            </button>
          ) : null}
        </div>
      ) : (
        <>
          {imageFiles.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {value.map((f, i) =>
                isImageFile(f) ? (
                  <div
                    key={`${f.url}-${i}`}
                    className="group img-checkerboard relative size-16 overflow-hidden rounded-md"
                  >
                    <img
                      src={f.url}
                      alt={f.name}
                      className="size-full cursor-zoom-in object-cover"
                      onClick={() =>
                        previewImage(previewList, imageFiles.indexOf(f))
                      }
                    />
                    {!readOnly ? (
                      <button
                        type="button"
                        onClick={() =>
                          onChange(value.filter((_, j) => j !== i))
                        }
                        className="absolute right-0 top-0 hidden rounded-bl bg-black/60 p-0.5 text-white group-hover:block"
                        aria-label={t('form.remove')}
                      >
                        <X className="size-3" />
                      </button>
                    ) : null}
                  </div>
                ) : null,
              )}
            </div>
          ) : null}
          {value.map((f, i) =>
            isImageFile(f) ? null : (
              <div
                key={`${f.url}-${i}`}
                className="flex items-center justify-between rounded-md bg-fill px-3 py-1.5 text-sm"
              >
                <a
                  href={`${f.url}?download&name=${encodeURIComponent(f.name)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="truncate text-foreground hover:underline"
                >
                  {f.name}
                </a>
                {!readOnly ? (
                  <button
                    type="button"
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </button>
                ) : null}
              </div>
            ),
          )}
        </>
      )}
      {error ? (
        <p className="break-all text-xs text-destructive">{error}</p>
      ) : null}
      {!readOnly ? (
        <Button asChild variant="outline" size="sm" className="cursor-pointer">
          <label>
            {uploading > 0 ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Plus className="size-4" />
            )}
            {uploading > 0
              ? t('form.uploading', { n: uploading })
              : t('form.addFile')}
            <input type="file" multiple className="hidden" onChange={onPick} />
          </label>
        </Button>
      ) : value.length === 0 ? (
        <span className="text-sm text-muted-foreground">
          {t('form.noFile')}
        </span>
      ) : null}
    </div>
  )
}

// ───────────────────────── 明细子表（可增删行） ─────────────────────────
/** 明细列的最小宽度（按控件需要），没列出的用 min-w-28 */
const COLUMN_MIN_WIDTH: Partial<Record<FieldDef['type'], string>> = {
  textarea: 'min-w-48',
  date: 'min-w-36',
  datetime: 'min-w-48',
  daterange: 'min-w-72',
  select: 'min-w-32',
  multiselect: 'min-w-40',
  user: 'min-w-40',
  dept: 'min-w-40',
  file: 'min-w-48',
}

function TableField({
  field,
  value,
  readOnly,
  onChange,
  errors,
  errorKey,
}: {
  field: FieldDef
  value: Array<Record<string, unknown>>
  readOnly: boolean
  onChange: (v: Array<Record<string, unknown>>) => void
  errors: FormErrors
  errorKey: string
}) {
  const t = useT()
  const cols = (field.columns ?? []).filter((c) => c.type !== 'desc')
  const addRow = () => onChange([...value, emptyTableRow(cols)])
  const delRow = (i: number) => onChange(value.filter((_, j) => j !== i))
  const setCell = (i: number, key: string, v: unknown) => {
    const next = value.map((row, j) => (j === i ? { ...row, [key]: v } : row))
    onChange(next)
  }

  return (
    <div className="space-y-2">
      <div className="overflow-x-auto rounded-lg bg-fill">
        <table className="w-full text-sm">
          <thead className="text-text-3">
            <tr>
              {cols.map((c) => (
                <th
                  key={c.key}
                  className="px-3 py-2 text-left font-medium whitespace-nowrap"
                >
                  {/* 列宽下限放在表头里撑开（表格单元格的 min-width 各浏览器不一致），窄屏横向滚动，不把控件挤坏 */}
                  <div className={COLUMN_MIN_WIDTH[c.type] ?? 'min-w-28'}>
                    {c.label}
                    {c.required ? (
                      <span className="ml-0.5 text-destructive">*</span>
                    ) : null}
                  </div>
                </th>
              ))}
              {!readOnly ? <th className="w-10" /> : null}
            </tr>
          </thead>
          <tbody>
            {value.length === 0 ? (
              <tr>
                <td
                  colSpan={cols.length + (readOnly ? 0 : 1)}
                  className="px-3 py-3 text-center text-muted-foreground"
                >
                  {t('form.noRows')}
                </td>
              </tr>
            ) : null}
            {value.map((row, i) => (
              <tr key={i} className="border-t border-separator align-top">
                {cols.map((c) => (
                  <td key={c.key} className="px-2 py-1.5">
                    <FieldControl
                      field={c}
                      value={row[c.key]}
                      onChange={(v) => setCell(i, c.key, v)}
                      readOnly={readOnly}
                      errors={errors}
                      errorKey={`${errorKey}[${i}].${c.key}`}
                    />
                    {errors[`${errorKey}[${i}].${c.key}`] ? (
                      <p className="mt-0.5 text-xs text-destructive">
                        {errors[`${errorKey}[${i}].${c.key}`]}
                      </p>
                    ) : null}
                  </td>
                ))}
                {!readOnly ? (
                  <td className="px-2 py-1.5 align-middle">
                    <button
                      type="button"
                      onClick={() => delRow(i)}
                      className="flex w-full items-center justify-center text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!readOnly ? (
        <Button variant="outline" size="sm" onClick={addRow}>
          <Plus className="size-4" /> {t('form.addRow')}
        </Button>
      ) : null}
    </div>
  )
}
