import * as React from 'react'
import { Plus, Trash2, Users, X } from 'lucide-react'
import { cn } from '#/lib/utils'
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '#/components/ui/dropdown-menu'
import {
  Drawer as DrawerRoot,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
} from '#/components/ui/drawer'
import { pickUsers } from '#/lib/form/picker'
import { useUsers } from '#/lib/use-users'
import { UserChip } from '#/components/ui/user-chip'
import {
  addBranch,
  approveModeLabel,
  conditionFields,
  insertAfter,
  insertInBranch,
  makeApprover,
  makeCondition,
  makeNotifier,
  makeRoute,
  opLabel,
  removeBranch,
  removeNode,
  setTypeLabel,
  updateBranch,
  updateNode,
} from '#/lib/designer/utils'
import type { ConditionField } from '#/lib/designer/utils'
import { useBackLayer } from '#/lib/back-intercept'
import { useT } from '#/lib/i18n/context'
import type { TFunc } from '#/lib/i18n/translate'
import type { ApproveMode, SetType } from '#/lib/engine/types'
import type { Condition, ConditionBranch, FlowNode } from '#/lib/engine/flow'
import type { FormSchema } from '#/lib/form/types'

// ────────────────────────────────────────────────────────────────────────
// 流程设计器（React 重写旧 workflow-vue3 画布）：垂直单链 + 条件分支并列。
// 节点：发起人(start) / 审批人(approver) / 抄送人(notifier) / 条件分支(route)。
// 产出 FlowNode 树，能被 lib/engine expandFlow 直接展开。
// 条件分支字段来源 = 该模板 form_schema 的数值/单选字段。
// ────────────────────────────────────────────────────────────────────────

// Radix Select 的 value 不能是空串，用哨兵代表条件「未选值」。
const COND_VALUE_NONE = '__none__'

export function FlowDesigner({
  value,
  schema,
  onChange,
}: {
  value: FlowNode
  schema: FormSchema
  onChange: (next: FlowNode) => void
}) {
  const t = useT()
  // 当前编辑的节点/分支 id（打开右侧配置面板）。
  const [editNodeId, setEditNodeId] = React.useState<string | null>(null)
  const [editBranch, setEditBranch] = React.useState<string | null>(null)
  const condFields = React.useMemo(() => conditionFields(schema), [schema])

  const addAfter = (
    parentId: string,
    kind: 'approver' | 'notifier' | 'route',
  ) => {
    const node =
      kind === 'approver'
        ? makeApprover(t)
        : kind === 'notifier'
          ? makeNotifier(t)
          : makeRoute(t)
    onChange(insertAfter(value, parentId, node))
  }
  const addInBranch = (
    branchId: string,
    kind: 'approver' | 'notifier' | 'route',
  ) => {
    const node =
      kind === 'approver'
        ? makeApprover(t)
        : kind === 'notifier'
          ? makeNotifier(t)
          : makeRoute(t)
    onChange(insertInBranch(value, branchId, node))
  }

  return (
    <>
      {/* 横向溢出时用 w-max + mx-auto：内容窄于容器则居中，宽于容器则靠左且左右都能滚到底
          （直接 items-center 会把左侧溢出裁掉、滚不到最左）。 */}
      <div className="overflow-x-auto py-4">
        <div className="mx-auto flex w-max flex-col items-center px-6">
          <NodeChain
            t={t}
            node={value}
            onAddAfter={addAfter}
            onAddInBranch={addInBranch}
            onEditNode={setEditNodeId}
            onEditBranch={setEditBranch}
            onDeleteNode={(id) => onChange(removeNode(value, id))}
            onAddBranch={(routeId) => onChange(addBranch(value, routeId, t))}
            onDeleteBranch={(routeId, branchId) =>
              onChange(removeBranch(value, routeId, branchId))
            }
            condFields={condFields}
          />
        </div>
      </div>

      {editNodeId ? (
        <NodeConfigPanel
          t={t}
          root={value}
          nodeId={editNodeId}
          onClose={() => setEditNodeId(null)}
          onChange={(patch) => onChange(updateNode(value, editNodeId, patch))}
        />
      ) : null}
      {editBranch ? (
        <BranchConfigPanel
          t={t}
          root={value}
          branchId={editBranch}
          condFields={condFields}
          onClose={() => setEditBranch(null)}
          onChange={(patch) => onChange(updateBranch(value, editBranch, patch))}
        />
      ) : null}
    </>
  )
}

// ───────────────────────── 链式渲染 ─────────────────────────

interface ChainProps {
  t: TFunc
  node: FlowNode
  onAddAfter: (
    parentId: string,
    kind: 'approver' | 'notifier' | 'route',
  ) => void
  onAddInBranch: (
    branchId: string,
    kind: 'approver' | 'notifier' | 'route',
  ) => void
  onEditNode: (id: string) => void
  onEditBranch: (id: string) => void
  onDeleteNode: (id: string) => void
  onAddBranch: (routeId: string) => void
  onDeleteBranch: (routeId: string, branchId: string) => void
  condFields: Array<ConditionField>
}

function NodeChain(props: ChainProps) {
  const { node } = props
  return (
    <div className="flex flex-col items-center">
      {node.type === 'route' ? (
        <RouteNode {...props} />
      ) : (
        <NodeCard {...props} />
      )}
      {/* 「+」加节点入口（route 自身的 childNode 也走这里） */}
      <AddButton
        t={props.t}
        parentId={node.nodeId}
        onAdd={(k) => props.onAddAfter(node.nodeId, k)}
      />
      {node.childNode ? <NodeChain {...props} node={node.childNode} /> : null}
    </div>
  )
}

function NodeCard(props: ChainProps) {
  const { t, node, onEditNode, onDeleteNode } = props
  const color =
    node.type === 'start'
      ? 'bg-slate-500'
      : node.type === 'approver'
        ? 'bg-orange-500'
        : 'bg-sky-500'
  const title =
    node.type === 'start'
      ? t('designer.node.initiator')
      : node.type === 'approver'
        ? t('designer.node.approver')
        : t('designer.node.cc')
  return (
    <div className="w-60 overflow-hidden rounded-lg border bg-card shadow-sm">
      <div
        className={cn(
          'flex items-center px-3 py-1.5 text-xs font-medium text-white',
          color,
        )}
      >
        <span className="flex-1">{node.name || title}</span>
        {node.type !== 'start' ? (
          <button
            type="button"
            onClick={() => onDeleteNode(node.nodeId)}
            className="opacity-80 hover:opacity-100"
          >
            <X className="size-3.5" />
          </button>
        ) : null}
      </div>
      <button
        type="button"
        onClick={() => node.type !== 'start' && onEditNode(node.nodeId)}
        disabled={node.type === 'start'}
        className="block w-full px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-accent disabled:cursor-default disabled:hover:bg-transparent"
      >
        {node.type === 'start'
          ? t('designer.flow.anyoneCanStart')
          : describeActor(node, t)}
      </button>
    </div>
  )
}

function describeActor(node: FlowNode, t: TFunc): string {
  const st: SetType = node.settype ?? 'specific'
  if (st === 'specific' || st === 'selfSelect') {
    const n = node.userIds?.length ?? 0
    return n > 0
      ? t('designer.flow.membersCount', { label: setTypeLabel(st, t), n })
      : t('designer.flow.selectMembers')
  }
  if (st === 'role') {
    const n = node.roleIds?.length ?? 0
    return n > 0
      ? t('designer.flow.rolesCount', { n })
      : t('designer.flow.selectRole')
  }
  if (st === 'leader')
    return t('designer.flow.leaderLevel', { n: node.directorLevel ?? 1 })
  return t('designer.flow.initiatorSelf')
}

function RouteNode(props: ChainProps) {
  const {
    t,
    node,
    onEditBranch,
    onAddBranch,
    onDeleteBranch,
    onAddInBranch,
    condFields,
  } = props
  const branches = node.conditionNodes ?? []
  // 多分支才画上下两条「合流横线」；横线左右各留 7rem（w-56 的一半），正好落在首/末分支中线。
  const multi = branches.length > 1
  return (
    <div className="flex flex-col items-center">
      {/* 「添加条件」放在正常流、分支上方，不再绝对定位，避免与上一个「+」重叠 */}
      <button
        type="button"
        onClick={() => onAddBranch(node.nodeId)}
        className="whitespace-nowrap rounded-full border bg-background px-3 py-1 text-xs hover:bg-accent"
      >
        <Plus className="mr-1 inline size-3" />
        {t('designer.flow.addCondition')}
      </button>
      <div className="h-4 w-px bg-border" />
      <div className="relative flex items-stretch gap-4">
        {multi ? (
          <>
            <div className="absolute top-0 right-28 left-28 h-px bg-border" />
            <div className="absolute bottom-0 right-28 left-28 h-px bg-border" />
          </>
        ) : null}
        {branches.map((b, i) => (
          <div
            key={b.nodeId}
            className="relative flex flex-col items-center pt-4"
          >
            {/* 顶部竖线：接上方合流横线（或单分支时接「添加条件」竖线） */}
            <div className="absolute top-0 left-1/2 h-4 w-px -translate-x-1/2 bg-border" />
            <div className="w-56 overflow-hidden rounded-lg border bg-card shadow-sm">
              <div className="flex items-center bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white">
                <span className="flex-1">
                  {b.name || t('designer.branch.n', { n: i + 1 })}
                </span>
                <button
                  type="button"
                  onClick={() => onDeleteBranch(node.nodeId, b.nodeId)}
                  className="opacity-80 hover:opacity-100"
                >
                  <X className="size-3.5" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => onEditBranch(b.nodeId)}
                className="block w-full px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-accent"
              >
                {describeBranch(b, condFields, t)}
              </button>
            </div>
            <AddButton
              t={t}
              parentId={b.nodeId}
              onAdd={(k) => onAddInBranch(b.nodeId, k)}
            />
            {b.childNode ? <NodeChain {...props} node={b.childNode} /> : null}
            {/* 底部竖线：用 flex-1 填满到分支行底部，接下方合流横线，使长短不一的分支也对齐合流 */}
            <div className="w-px flex-1 bg-border" />
          </div>
        ))}
      </div>
    </div>
  )
}

function describeBranch(
  b: ConditionBranch,
  fields: Array<ConditionField>,
  t: TFunc,
): string {
  const conds = b.conditions ?? []
  if (conds.length === 0) return t('designer.flow.defaultBranch')
  return conds
    .map((c) => {
      const f = fields.find((x) => x.field === c.field)
      return `${f?.label ?? c.field} ${opLabel(c.op, t)} ${String(c.value)}`
    })
    .join(t('designer.flow.condJoin'))
}

function AddButton({
  t,
  onAdd,
}: {
  t: TFunc
  parentId: string
  onAdd: (kind: 'approver' | 'notifier' | 'route') => void
}) {
  // 用 DropdownMenu（portal 渲染），避免被画布的 overflow-x-auto 容器裁剪。
  return (
    <div className="flex flex-col items-center">
      <div className="h-5 w-px bg-border" />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('designer.flow.addNode')}
            className="flex size-6 items-center justify-center rounded-full border bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <Plus className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="min-w-28">
          {(
            [
              ['approver', t('designer.node.approver')],
              ['notifier', t('designer.node.cc')],
              ['route', t('designer.node.route')],
            ] as const
          ).map(([k, label]) => (
            <DropdownMenuItem key={k} onSelect={() => onAdd(k)}>
              {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <div className="h-5 w-px bg-border" />
    </div>
  )
}

// ───────────────────────── 配置面板（侧滑） ─────────────────────────

function Drawer({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: React.ReactNode
}) {
  // 右侧抽屉（shadcn Drawer / vaul）。挂载即打开。
  // 关闭不能直接 onClose——父级会立刻卸载本组件，vaul 来不及播放滑出动画（表现为「直接隐藏」）。
  // 改为：关闭先把 open 置 false 让 vaul 播放滑出，待 onAnimationEnd(false) 动画结束再 onClose 卸载。
  const [open, setOpen] = React.useState(true)
  // 返回拦截关闭：先 setOpen(false) 播放滑出动画，再用兜底定时器确保 onClose 卸载。
  // 因为 onBeforeClose 从宿主外部翻转 open 时，vaul 的 onAnimationEnd 不一定触发（左上角 X /
  // 点遮罩是 vaul 自身关闭，onAnimationEnd 可靠）；不兜底卸载会残留 open=false 的实例 + vaul
  // 体锁，导致「关掉后无法再次打开」。若 onAnimationEnd 也触发，onClose 幂等、无副作用。
  const closeWithAnim = React.useCallback(() => {
    setOpen(false)
    window.setTimeout(onClose, 600)
  }, [onClose])
  useBackLayer(open, closeWithAnim)
  return (
    <DrawerRoot
      open={open}
      direction="right"
      onOpenChange={(o) => {
        if (!o) setOpen(false)
      }}
      onAnimationEnd={(o) => {
        if (!o) onClose()
      }}
    >
      <DrawerContent
        className="flex flex-col sm:max-w-md"
        // 取消 Esc 关闭：关闭统一交给左上角 X / DooTask 关闭窗口前的询问（onBeforeClose）。
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        {/* 关闭按钮放标题前面（左侧），避开右上角被胶囊遮挡 */}
        <DrawerHeader className="flex-row items-center gap-2 space-y-0 border-b">
          <DrawerClose className="text-muted-foreground hover:text-foreground">
            <X className="size-5" />
          </DrawerClose>
          <DrawerTitle className="text-base">{title}</DrawerTitle>
        </DrawerHeader>
        <div className="flex-1 space-y-4 overflow-y-auto p-4">{children}</div>
      </DrawerContent>
    </DrawerRoot>
  )
}

function findNode(root: FlowNode, id: string): FlowNode | null {
  if (root.nodeId === id) return root
  for (const b of root.conditionNodes ?? [])
    if (b.childNode) {
      const f = findNode(b.childNode, id)
      if (f) return f
    }
  return root.childNode ? findNode(root.childNode, id) : null
}

function findBranch(root: FlowNode, id: string): ConditionBranch | null {
  for (const b of root.conditionNodes ?? []) {
    if (b.nodeId === id) return b
    if (b.childNode) {
      const f = findBranch(b.childNode, id)
      if (f) return f
    }
  }
  return root.childNode ? findBranch(root.childNode, id) : null
}

function NodeConfigPanel({
  t,
  root,
  nodeId,
  onClose,
  onChange,
}: {
  t: TFunc
  root: FlowNode
  nodeId: string
  onClose: () => void
  onChange: (patch: Partial<FlowNode>) => void
}) {
  const node = findNode(root, nodeId)
  // useUsers 必须无条件调用（hooks 规则）；node 为空时传空数组。
  const userOf = useUsers(node?.userIds ?? [])
  if (!node) return null
  const isApprover = node.type === 'approver'
  const st: SetType = node.settype ?? 'specific'

  const pickUserIds = async () => {
    const r = await pickUsers({ value: node.userIds ?? [], multiple: true })
    if (r.status === 'picked') onChange({ userIds: r.ids })
  }

  return (
    <Drawer
      title={
        isApprover
          ? t('designer.flow.approverSettings')
          : t('designer.flow.ccSettings')
      }
      onClose={onClose}
    >
      <div className="space-y-1.5">
        <Label>{t('designer.flow.nodeName')}</Label>
        <Input
          value={node.name ?? ''}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </div>

      <div className="space-y-1.5">
        <Label>
          {isApprover
            ? t('designer.flow.approverSource')
            : t('designer.flow.ccSource')}
        </Label>
        <Select
          value={st}
          onValueChange={(v) => onChange({ settype: v as SetType })}
        >
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {isApprover ? (
              <>
                <SelectItem value="specific">
                  {t('designer.settype.specific')}
                </SelectItem>
                <SelectItem value="leader">
                  {t('designer.flow.deptManager')}
                </SelectItem>
                <SelectItem value="initiator">
                  {t('designer.flow.initiatorSelf')}
                </SelectItem>
              </>
            ) : (
              <SelectItem value="specific">
                {t('designer.settype.specific')}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
        {isApprover && st === 'leader' ? (
          <p className="text-xs text-muted-foreground">
            {t('designer.flow.leaderHint')}
          </p>
        ) : null}
      </div>

      {st === 'specific' ? (
        <div className="space-y-2">
          <Label>{t('designer.flow.selectMembersLabel')}</Label>
          <div className="flex flex-wrap items-center gap-2">
            {(node.userIds ?? []).map((id) => (
              <span
                key={id}
                className="inline-flex items-center gap-1 rounded-md bg-secondary py-1 pr-2 pl-1 text-xs"
              >
                <UserChip user={userOf(id)} />
                <button
                  type="button"
                  onClick={() =>
                    onChange({
                      userIds: (node.userIds ?? []).filter((x) => x !== id),
                    })
                  }
                  className="text-muted-foreground hover:text-foreground"
                >
                  ×
                </button>
              </span>
            ))}
            <Button variant="outline" size="sm" onClick={pickUserIds}>
              <Users className="size-3" /> {t('designer.flow.select')}
            </Button>
          </div>
        </div>
      ) : null}

      {isApprover && st === 'leader' ? (
        <div className="space-y-1.5">
          <Label>{t('designer.flow.leaderLevelLabel')}</Label>
          <Select
            value={String(node.directorLevel ?? 1)}
            onValueChange={(v) => onChange({ directorLevel: Number(v) })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[1, 2, 3, 4, 5].map((n) => (
                <SelectItem key={n} value={String(n)}>
                  {n === 1
                    ? t('designer.flow.directManager')
                    : t('designer.flow.managerLevelN', { n })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {isApprover && (st === 'specific' || st === 'leader') ? (
        <div className="space-y-1.5">
          <Label>{t('designer.flow.multiApproveMode')}</Label>
          <Select
            value={node.approveMode ?? 'or'}
            onValueChange={(v) => onChange({ approveMode: v as ApproveMode })}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(['or', 'cosign', 'sequence'] as const).map((m) => (
                <SelectItem key={m} value={m}>
                  {approveModeLabel(m, t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <Label>{t('designer.flow.dueHours')}</Label>
        <Input
          type="number"
          value={node.dueHours ?? ''}
          onChange={(e) =>
            onChange({
              dueHours:
                e.target.value === '' ? undefined : Number(e.target.value),
            })
          }
        />
      </div>
      <p className="text-xs text-muted-foreground">
        {t('designer.flow.roleHint')}
      </p>
    </Drawer>
  )
}

function BranchConfigPanel({
  t,
  root,
  branchId,
  condFields,
  onClose,
  onChange,
}: {
  t: TFunc
  root: FlowNode
  branchId: string
  condFields: Array<ConditionField>
  onClose: () => void
  onChange: (patch: Partial<ConditionBranch>) => void
}) {
  const branch = findBranch(root, branchId)
  if (!branch) return null
  const conds = branch.conditions ?? []

  const setCond = (i: number, patch: Partial<Condition>) =>
    onChange({
      conditions: conds.map((c, j) => (j === i ? { ...c, ...patch } : c)),
    })
  const addCond = () => {
    if (condFields.length === 0) return
    onChange({ conditions: [...conds, makeCondition(condFields[0].field)] })
  }
  const delCond = (i: number) =>
    onChange({ conditions: conds.filter((_, j) => j !== i) })

  return (
    <Drawer title={t('designer.flow.conditionSettings')} onClose={onClose}>
      <div className="space-y-1.5">
        <Label>{t('designer.flow.branchName')}</Label>
        <Input
          value={branch.name ?? ''}
          onChange={(e) => onChange({ name: e.target.value })}
        />
      </div>

      {condFields.length === 0 ? (
        <p className="rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
          {t('designer.flow.noConditionField')}
        </p>
      ) : (
        <div className="space-y-2">
          <Label>{t('designer.flow.conditionsAnd')}</Label>
          {conds.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              {t('designer.flow.noConditionDefault')}
            </p>
          ) : null}
          {conds.map((c, i) => {
            const field = condFields.find((f) => f.field === c.field)
            return (
              <div key={i} className="flex items-center gap-1.5">
                <Select
                  value={c.field}
                  onValueChange={(v) => setCond(i, { field: v })}
                >
                  <SelectTrigger className="h-8 w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {condFields.map((f) => (
                      <SelectItem key={f.field} value={f.field}>
                        {f.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={c.op}
                  onValueChange={(v) =>
                    setCond(i, { op: v as Condition['op'] })
                  }
                >
                  <SelectTrigger className="h-8 w-24">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(field?.numeric
                      ? (['gt', 'gte', 'lt', 'lte', 'eq', 'ne'] as const)
                      : (['eq', 'ne'] as const)
                    ).map((op) => (
                      <SelectItem key={op} value={op}>
                        {opLabel(op, t)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {field?.options && field.options.length > 0 ? (
                  <Select
                    value={
                      c.value === undefined ||
                      c.value === null ||
                      c.value === ''
                        ? COND_VALUE_NONE
                        : String(c.value)
                    }
                    onValueChange={(v) => {
                      if (v === COND_VALUE_NONE) {
                        setCond(i, { value: '' })
                        return
                      }
                      const opt = field.options!.find(
                        (o) => String(o.value) === v,
                      )
                      setCond(i, { value: opt ? opt.value : v })
                    }}
                  >
                    <SelectTrigger className="h-8 w-full">
                      <SelectValue placeholder={t('designer.flow.pleaseSelect')} />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={COND_VALUE_NONE}>
                        {t('designer.flow.pleaseSelect')}
                      </SelectItem>
                      {field.options.map((o) => (
                        <SelectItem key={String(o.value)} value={String(o.value)}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input
                    className="h-8"
                    type={field?.numeric ? 'number' : 'text'}
                    value={
                      c.value === undefined || c.value === null
                        ? ''
                        : String(c.value)
                    }
                    onChange={(e) =>
                      setCond(i, {
                        value: field?.numeric
                          ? e.target.value === ''
                            ? ''
                            : Number(e.target.value)
                          : e.target.value,
                      })
                    }
                  />
                )}
                <button
                  type="button"
                  onClick={() => delCond(i)}
                  className="text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
            )
          })}
          <Button variant="outline" size="sm" onClick={addCond}>
            <Plus className="size-3" /> {t('designer.flow.addCondition2')}
          </Button>
        </div>
      )}
    </Drawer>
  )
}
