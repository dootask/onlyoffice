import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"

import {
  flexRender,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
  type Row,
} from "@tanstack/react-table"
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core"
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers"
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable"
import { CSS } from "@dnd-kit/utilities"
import { ArrowDown, ArrowUp, Eye, EyeOff, Move, Plug, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { ScrollArea } from "@/components/ui/scroll-area"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { parseModelNames, serializeModels, THINKING_EFFORTS, type ThinkingEffort } from "@/lib/aibot"
import type { MCPConfig } from "@/data/mcp-config"
import { useI18n } from "@/lib/i18n-context"
import { cn } from "@/lib/utils"

type ModelTableRow = {
  id: string
  value: string
  label: string
  thinking: ThinkingEffort
  hidden: boolean
}

type ModelTableCellKey = "value" | "label"

const createRowId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2, 12)

const serializeRows = (rows: ModelTableRow[]) => serializeModels(rows)

const parseRows = (value: string, previousRows: ModelTableRow[] = []) => {
  return parseModelNames(value).map((item, index) => {
    const id = previousRows[index]?.id ?? `row-${createRowId()}`
    return {
      id,
      value: item.value,
      label: item.label,
      thinking: item.thinking,
      hidden: item.hidden,
    }
  })
}

const createRow = (): ModelTableRow => ({
  id: `row-${createRowId()}`,
  value: "",
  label: "",
  thinking: "off",
  hidden: false,
})

// 把当前行的拖拽手柄绑定信息下发到 actions 单元格里的 DragHandle（拖柄与 <tr> 隔着列渲染，用 context 打通）
type RowDndValue =
  | Pick<
      ReturnType<typeof useSortable>,
      "attributes" | "listeners" | "setActivatorNodeRef"
    >
  | null

const RowDndContext = createContext<RowDndValue>(null)

// 可排序的表格行：拖拽时自身跟随指针平移、其余行实时让位，形成"插入到此处"的预览
function SortableRow({
  id,
  className,
  children,
}: {
  id: string
  className?: string
  children: ReactNode
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id })
  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  }
  return (
    <RowDndContext.Provider value={{ attributes, listeners, setActivatorNodeRef }}>
      <TableRow
        ref={setNodeRef}
        style={style}
        className={cn(
          className,
          isDragging && "relative z-10 bg-overlay shadow-overlay",
        )}
      >
        {children}
      </TableRow>
    </RowDndContext.Provider>
  )
}

// 拖拽手柄：按住它才触发排序，避免与单元格内输入框/选择框冲突。
// 用 Button（ghost/icon）与同列的隐藏/删除按钮保持一致的尺寸与对齐。
function DragHandle({ label, disabled }: { label: string; disabled?: boolean }) {
  const dnd = useContext(RowDndContext)
  return (
    <Button
      ref={dnd?.setActivatorNodeRef}
      type="button"
      variant="ghost"
      size="icon"
      disabled={disabled}
      title={label}
      aria-label={label}
      {...(dnd?.attributes ?? {})}
      {...(disabled ? {} : (dnd?.listeners ?? {}))}
      className="cursor-grab touch-none text-text-2 active:cursor-grabbing"
    >
      <Move className="h-4 w-4" />
    </Button>
  )
}

export interface ModelListTableProps {
  value: string
  onChange: (next: string) => void
  modelLabel: string
  displayLabel: string
  actionLabel: string
  addButtonLabel: string
  emptyLabel: string
  removeLabel: string
  removeSelectedLabel: string
  modelPlaceholder: string
  labelPlaceholder: string
  maxLength?: number
  disabled?: boolean
  mcps?: MCPConfig[]
  onToggleModelMcp?: (modelId: string, mcpId: string, checked: boolean) => void
  onApplyModelMcpToAll?: (sourceModelId: string, allModelIds: string[]) => void
  // 新拉取加入的模型 code，命中行用背景色高亮
  highlightedValues?: string[]
}

export interface ModelListTableHandle {
  /** 同步读取当前最新序列化值（绕过 onChange 的 React 异步刷新，供保存时长度校验用） */
  getSerializedValue: () => string
}

export const ModelListTable = forwardRef<ModelListTableHandle, ModelListTableProps>(({
  value,
  onChange,
  modelLabel,
  displayLabel,
  actionLabel,
  addButtonLabel,
  emptyLabel,
  removeLabel,
  removeSelectedLabel,
  modelPlaceholder,
  labelPlaceholder,
  maxLength,
  disabled,
  mcps,
  onToggleModelMcp,
  onApplyModelMcpToAll,
  highlightedValues,
}, ref) => {
  const { t } = useI18n()
  const highlightedSet = useMemo(
    () => new Set((highlightedValues ?? []).filter(Boolean)),
    [highlightedValues],
  )
  const enabledMcps = useMemo(
    () => (mcps ?? []).filter((mcp) => mcp.enabled !== false),
    [mcps],
  )
  // MCP 相关数据/回调放进 ref，避免它们进 columns 依赖：勾选 MCP 会改变 enabledMcps，
  // 若 columns 因此重建，flexRender 会把新的 cell 函数当成新组件类型 → 单元格（含 Popover）被卸载重挂 → 弹窗关闭。
  const enabledMcpsRef = useRef(enabledMcps)
  enabledMcpsRef.current = enabledMcps
  const onToggleModelMcpRef = useRef(onToggleModelMcp)
  onToggleModelMcpRef.current = onToggleModelMcp
  const onApplyModelMcpToAllRef = useRef(onApplyModelMcpToAll)
  onApplyModelMcpToAllRef.current = onApplyModelMcpToAll
  const [rows, setRows] = useState<ModelTableRow[]>(() => parseRows(value))
  const rowsRef = useRef(rows)
  const lastSerializedRef = useRef(value)
  const activeCellRef = useRef<{ rowId: string; key: ModelTableCellKey } | null>(null)
  // 勾选的行（按 row.id）
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  // 获取模型列表后，待自动勾选的模型 code（由 highlightedValues 触发，等行刷新后映射成 row.id）
  const pendingSelectValuesRef = useRef<Set<string> | null>(null)

  const serializedValue = useMemo(() => serializeRows(rows), [rows])
  const selectedCount = useMemo(
    () => rows.reduce((n, row) => (selectedIds.has(row.id) ? n + 1 : n), 0),
    [rows, selectedIds],
  )

  // 供父级保存时同步读取最新值（rowsRef 始终最新，不受 onChange 的异步 setState 影响）
  useImperativeHandle(
    ref,
    () => ({ getSerializedValue: () => serializeRows(rowsRef.current) }),
    [],
  )

  useEffect(() => {
    rowsRef.current = rows
  }, [rows])

  // highlightedValues 变化 = 一次新的"获取模型列表"：自动勾选这些模型，原有列表保持不选；为空则清空选择
  useEffect(() => {
    const values = (highlightedValues ?? []).filter(Boolean)
    if (values.length === 0) {
      pendingSelectValuesRef.current = null
      setSelectedIds(new Set())
      return
    }
    const set = new Set(values)
    // value 若同帧变化（合并新模型），行尚未刷新 → 暂存，待下方 value 同步 effect 用最新行映射
    pendingSelectValuesRef.current = set
    // value 未变化时行已是最新，立即映射兜底
    setSelectedIds(
      new Set(rowsRef.current.filter((r) => set.has(r.value.trim())).map((r) => r.id)),
    )
  }, [highlightedValues])

  useEffect(() => {
    if (value === lastSerializedRef.current) {
      return
    }
    lastSerializedRef.current = value
    const next = parseRows(value, rowsRef.current)
    rowsRef.current = next
    setRows(next)
    const pending = pendingSelectValuesRef.current
    if (pending) {
      pendingSelectValuesRef.current = null
      setSelectedIds(new Set(next.filter((r) => pending.has(r.value.trim())).map((r) => r.id)))
    }
  }, [value])

  const commitRows = useCallback(
    (rowsToCommit: ModelTableRow[]) => {
      const serialized = serializeRows(rowsToCommit)
      if (serialized === lastSerializedRef.current) {
        return
      }
      lastSerializedRef.current = serialized
      onChange(serialized)
    },
    [onChange],
  )

  const updateRows = useCallback(
    (updater: (prev: ModelTableRow[]) => ModelTableRow[], commit: boolean) => {
      setRows((prev) => {
        const next = updater(prev)
        rowsRef.current = next
        if (commit) {
          commitRows(next)
        }
        return next
      })
    },
    [commitRows],
  )

  const handleCellFocus = useCallback((rowId: string, key: ModelTableCellKey) => {
    activeCellRef.current = { rowId, key }
  }, [])

  const handleCellBlur = useCallback(() => {
    activeCellRef.current = null
    commitRows(rowsRef.current)
  }, [commitRows])

  const handleCellChange = useCallback(
    (rowId: string, key: "value" | "label", nextValue: string) => {
      updateRows(
        (prev) =>
          prev.map((row) => (row.id === rowId ? { ...row, [key]: nextValue } : row)),
        false,
      )
    },
    [updateRows],
  )

  const handleThinkingChange = useCallback(
    (rowId: string, nextValue: ThinkingEffort) => {
      updateRows(
        (prev) => prev.map((row) => (row.id === rowId ? { ...row, thinking: nextValue } : row)),
        true,
      )
    },
    [updateRows],
  )

  const handleRemoveRow = useCallback(
    (rowId: string) => {
      updateRows((prev) => prev.filter((row) => row.id !== rowId), true)
    },
    [updateRows],
  )

  const handleToggleHidden = useCallback(
    (rowId: string) => {
      updateRows(
        (prev) => prev.map((row) => (row.id === rowId ? { ...row, hidden: !row.hidden } : row)),
        true,
      )
    },
    [updateRows],
  )

  const handleMoveRow = useCallback(
    (rowId: string, delta: number) => {
      updateRows(
        (prev) => {
          const currentIndex = prev.findIndex((row) => row.id === rowId)
          if (currentIndex === -1) {
            return prev
          }
          const targetIndex = currentIndex + delta
          if (targetIndex < 0 || targetIndex >= prev.length) {
            return prev
          }
          const next = [...prev]
          const [item] = next.splice(currentIndex, 1)
          next.splice(targetIndex, 0, item)
          return next
        },
        true,
      )
    },
    [updateRows],
  )

  // 仅桌面端（有精确指针的鼠标环境）启用拖拽排序；触摸端沿用上/下箭头
  const [isDesktopPointer, setIsDesktopPointer] = useState(false)
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return
    }
    const query = window.matchMedia("(pointer: fine)")
    const update = () => setIsDesktopPointer(query.matches)
    update()
    query.addEventListener?.("change", update)
    return () => query.removeEventListener?.("change", update)
  }, [])

  // 指针需移动 4px 才算拖拽，避免点击手柄误触；键盘可 Tab 到手柄后用方向键排序
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const handleDragEnd = useCallback(
    (event: DragEndEvent) => {
      const { active, over } = event
      if (!over || active.id === over.id) {
        return
      }
      updateRows(
        (prev) => {
          const from = prev.findIndex((row) => row.id === active.id)
          const to = prev.findIndex((row) => row.id === over.id)
          if (from === -1 || to === -1 || from === to) {
            return prev
          }
          return arrayMove(prev, from, to)
        },
        true,
      )
    },
    [updateRows],
  )

  const handleAddRow = useCallback(() => {
    updateRows((prev) => [...prev, createRow()], true)
  }, [updateRows])

  const handleToggleAll = useCallback((checked: boolean) => {
    setSelectedIds(checked ? new Set(rowsRef.current.map((row) => row.id)) : new Set())
  }, [])

  const handleToggleRow = useCallback((rowId: string, checked: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (checked) {
        next.add(rowId)
      } else {
        next.delete(rowId)
      }
      return next
    })
  }, [])

  const handleRemoveSelected = useCallback(() => {
    updateRows((prev) => prev.filter((row) => !selectedIds.has(row.id)), true)
    setSelectedIds(new Set())
  }, [updateRows, selectedIds])

  const handleSetSelectedHidden = useCallback(
    (hidden: boolean) => {
      updateRows(
        (prev) => prev.map((row) => (selectedIds.has(row.id) ? { ...row, hidden } : row)),
        true,
      )
    },
    [updateRows, selectedIds],
  )

  const columns = useMemo<ColumnDef<ModelTableRow>[]>(
    () => [
      {
        id: "select",
        header: ({ table }) => {
          const allRows = table.getRowModel().rows
          const total = allRows.length
          const selected = allRows.reduce(
            (n, item) => (selectedIds.has(item.original.id) ? n + 1 : n),
            0,
          )
          return (
            <Checkbox
              checked={total > 0 && selected === total}
              indeterminate={selected > 0 && selected < total}
              disabled={disabled || total === 0}
              onCheckedChange={(checked) => handleToggleAll(checked)}
              className="justify-center"
            />
          )
        },
        cell: ({ row }) => (
          <Checkbox
            checked={selectedIds.has(row.original.id)}
            disabled={disabled}
            onCheckedChange={(checked) => handleToggleRow(row.original.id, checked)}
            className="justify-center"
          />
        ),
        meta: {
          headerClassName: "w-[40px]",
          cellClassName: "w-[40px] text-center",
        },
      },
      {
        accessorKey: "value",
        header: () => modelLabel,
        cell: ({ row }) => (
          <Input
            value={row.original.value}
            placeholder={modelPlaceholder}
            onChange={(event) => handleCellChange(row.original.id, "value", event.target.value)}
            disabled={disabled}
            onFocus={() => handleCellFocus(row.original.id, "value")}
            onBlur={handleCellBlur}
            data-model-cell={`${row.original.id}-value`}
          />
        ),
        meta: {
          headerClassName: "min-w-[160px]",
          cellClassName: "min-w-[160px]",
        },
      },
      {
        accessorKey: "label",
        header: () => displayLabel,
        cell: ({ row }) => (
          <Input
            value={row.original.label}
            placeholder={labelPlaceholder}
            onChange={(event) => handleCellChange(row.original.id, "label", event.target.value)}
            disabled={disabled}
            onFocus={() => handleCellFocus(row.original.id, "label")}
            onBlur={handleCellBlur}
            data-model-cell={`${row.original.id}-label`}
          />
        ),
        meta: {
          headerClassName: "min-w-[160px]",
          cellClassName: "min-w-[160px]",
        },
      },
      {
        id: "thinking",
        header: () => t("sheet.models.column.thinking"),
        cell: ({ row }) => (
          <Select
            value={row.original.thinking}
            onValueChange={(next) => handleThinkingChange(row.original.id, next as ThinkingEffort)}
            disabled={disabled}
          >
            <SelectTrigger className="w-[88px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {THINKING_EFFORTS.map((level) => (
                <SelectItem key={level} value={level}>
                  {t(`sheet.models.thinking.${level}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ),
        meta: {
          headerClassName: "w-[100px]",
        },
      },
      {
        id: "mcp",
        header: () => t("sheet.models.column.mcp"),
        cell: ({ row, table }) => {
          const modelId = row.original.value.trim()
          const enabledMcpsNow = enabledMcpsRef.current
          const count = modelId
            ? enabledMcpsNow.filter((mcp) =>
                (mcp.supportedModels ?? []).some((m) => m.id === modelId),
              ).length
            : 0
          return (
            <Popover modal>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="secondary"
                  className="px-2.5"
                  disabled={disabled}
                >
                  <Plug className="h-3.5 w-3.5" />
                  <Badge variant="secondary" className="justify-center px-1.5 min-w-[22px]">
                    {count}
                  </Badge>
                </Button>
              </PopoverTrigger>
              <PopoverContent
                align="end"
                className="pointer-events-auto w-72 p-0"
                onOpenAutoFocus={(event) => event.preventDefault()}
              >
                <div className="px-3 pt-3 text-sm font-medium">
                  {t("sheet.models.mcpPickerTitle")}
                  {modelId && <span className="text-text-2"> · {modelId}</span>}
                </div>
                {!modelId ? (
                  <p className="px-3 py-3 text-sm text-text-2">
                    {t("sheet.models.mcpNeedId")}
                  </p>
                ) : enabledMcpsNow.length === 0 ? (
                  <p className="px-3 py-3 text-sm text-text-2">
                    {t("sheet.models.mcpEmpty")}
                  </p>
                ) : (
                  <>
                    <ScrollArea className="max-h-60">
                      <ul className="space-y-2 px-3 py-3">
                        {enabledMcpsNow.map((mcp) => {
                          const checked = (mcp.supportedModels ?? []).some((m) => m.id === modelId)
                          return (
                            <li key={mcp.id} className="flex items-center gap-2">
                              <Checkbox
                                id={`mcp-${mcp.id}-${row.original.id}`}
                                checked={checked}
                                disabled={disabled}
                                onCheckedChange={(next) =>
                                  onToggleModelMcpRef.current?.(modelId, mcp.id, next === true)
                                }
                              />
                              <label
                                htmlFor={`mcp-${mcp.id}-${row.original.id}`}
                                className="cursor-pointer text-sm leading-none"
                              >
                                {mcp.name}
                              </label>
                            </li>
                          )
                        })}
                      </ul>
                    </ScrollArea>
                    {onApplyModelMcpToAllRef.current && (
                      <div className="p-2 pt-0">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="w-full"
                          disabled={disabled}
                          onClick={() => {
                            const allModelIds = table
                              .getRowModel()
                              .rows.map((item) => item.original.value.trim())
                              .filter(Boolean)
                            onApplyModelMcpToAllRef.current?.(modelId, allModelIds)
                          }}
                        >
                          {t("sheet.models.mcpApplyAll")}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </PopoverContent>
            </Popover>
          )
        },
        meta: {
          headerClassName: "w-[96px]",
          cellClassName: "text-center",
        },
      },
      {
        id: "actions",
        header: () => <span className="sr-only">{actionLabel}</span>,
        cell: ({ row, table }) => {
          const index = table.getRowModel().rows.findIndex((item) => item.id === row.id)
          const isFirst = index === 0
          const isLast = index === table.getRowModel().rows.length - 1
          const isHidden = row.original.hidden
          return (
            <div className="flex items-center justify-center gap-1">
              {isDesktopPointer && (
                <DragHandle label={t("sheet.models.dragHandle")} disabled={disabled} />
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => handleToggleHidden(row.original.id)}
                disabled={disabled}
                title={isHidden ? t("sheet.models.show") : t("sheet.models.hide")}
              >
                {isHidden ? (
                  <EyeOff className="h-4 w-4 text-text-2" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
                <span className="sr-only">
                  {isHidden ? t("sheet.models.show") : t("sheet.models.hide")}
                </span>
              </Button>
              {!isDesktopPointer && (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleMoveRow(row.original.id, -1)}
                    disabled={disabled || isFirst}
                  >
                    <ArrowUp className="h-4 w-4" />
                    <span className="sr-only">Move up</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleMoveRow(row.original.id, 1)}
                    disabled={disabled || isLast}
                  >
                    <ArrowDown className="h-4 w-4" />
                    <span className="sr-only">Move down</span>
                  </Button>
                </>
              )}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => handleRemoveRow(row.original.id)}
                disabled={disabled}
              >
                <Trash2 className="h-4 w-4" />
                <span className="sr-only">{removeLabel}</span>
              </Button>
            </div>
          )
        },
        meta: {
          headerClassName: isDesktopPointer ? "w-[120px]" : "w-[156px]",
          cellClassName: "text-center",
        },
      },
    ],
    [
      actionLabel,
      disabled,
      displayLabel,
      selectedIds,
      handleToggleAll,
      handleToggleRow,
      handleCellBlur,
      handleCellChange,
      handleCellFocus,
      handleMoveRow,
      handleRemoveRow,
      handleToggleHidden,
      handleThinkingChange,
      isDesktopPointer,
      labelPlaceholder,
      modelLabel,
      modelPlaceholder,
      removeLabel,
      t,
    ],
  )

  const table = useReactTable({
    data: rows,
    columns,
    getCoreRowModel: getCoreRowModel(),
    getRowId: (row) => row.id,
  })

  useLayoutEffect(() => {
    const active = activeCellRef.current
    if (!active) {
      return
    }
    if (typeof document === "undefined") {
      return
    }
    const selector = `[data-model-cell="${active.rowId}-${active.key}"]`
    const element = document.querySelector<HTMLInputElement>(selector)
    if (!element || element === document.activeElement) {
      return
    }
    element.focus()
    const length = element.value.length
    element.setSelectionRange?.(length, length)
  }, [rows])

  useEffect(() => {
    return () => {
      activeCellRef.current = null
    }
  }, [])

  const currentLength = serializedValue.length
  const isAddDisabled =
    disabled ||
    (typeof maxLength === "number" && maxLength > 0 && currentLength >= maxLength)

  const rowClassName = (row: Row<ModelTableRow>) =>
    cn(
      highlightedSet.has(row.original.value.trim()) && "bg-primary-soft",
      row.original.hidden && "opacity-55",
    )

  const renderRowCells = (row: Row<ModelTableRow>) =>
    row.getVisibleCells().map((cell) => (
      <TableCell
        key={cell.id}
        className={cn("whitespace-nowrap", cell.column.columnDef.meta?.cellClassName)}
      >
        {flexRender(cell.column.columnDef.cell, cell.getContext())}
      </TableCell>
    ))

  return (
    <div>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => (
                  <TableHead
                    key={header.id}
                    className={cn(
                      "whitespace-nowrap",
                      header.column.columnDef.meta?.headerClassName,
                    )}
                  >
                    {header.isPlaceholder
                      ? null
                      : flexRender(header.column.columnDef.header, header.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length ? (
              isDesktopPointer ? (
                <DndContext
                  sensors={sensors}
                  collisionDetection={closestCenter}
                  modifiers={[restrictToVerticalAxis, restrictToParentElement]}
                  onDragEnd={handleDragEnd}
                >
                  <SortableContext
                    items={table.getRowModel().rows.map((row) => row.original.id)}
                    strategy={verticalListSortingStrategy}
                  >
                    {table.getRowModel().rows.map((row) => (
                      <SortableRow key={row.id} id={row.original.id} className={rowClassName(row)}>
                        {renderRowCells(row)}
                      </SortableRow>
                    ))}
                  </SortableContext>
                </DndContext>
              ) : (
                table.getRowModel().rows.map((row) => (
                  <TableRow key={row.id} className={rowClassName(row)}>
                    {renderRowCells(row)}
                  </TableRow>
                ))
              )
            ) : (
              <TableRow>
                <TableCell colSpan={columns.length} className="h-16 text-center text-sm text-text-2">
                  {emptyLabel}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={handleAddRow}
          disabled={isAddDisabled}
        >
          {addButtonLabel}
        </Button>
        {selectedCount > 0 && (
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => handleSetSelectedHidden(true)}
              disabled={disabled}
            >
              <EyeOff className="h-4 w-4" />
              {t("sheet.models.hideSelected")}
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => handleSetSelectedHidden(false)}
              disabled={disabled}
            >
              <Eye className="h-4 w-4" />
              {t("sheet.models.showSelected")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={handleRemoveSelected}
              disabled={disabled}
            >
              {removeSelectedLabel} ({selectedCount})
            </Button>
          </>
        )}
      </div>
    </div>
  )
})

ModelListTable.displayName = "ModelListTable"
