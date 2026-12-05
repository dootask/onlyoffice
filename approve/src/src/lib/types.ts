// 审批中心共享类型（前后端共用）。M0 仅含鉴权与用户展示相关类型，
// 业务模型（审批单 / 流程定义等）在后续阶段补充。
import type { FormSchema } from '#/lib/form/types'

/** 当前请求用户（由 auth.requireUser 反查主程序得到）。 */
export interface AuthUser {
  userId: number
  nickname: string
  email?: string
  /** 是否为管理员（配置 APPROVE_ADMIN_USER_IDS 时按名单判定，留空时回退 DooTask 系统管理员）。 */
  isAdmin: boolean
}

/** 用户展示信息（昵称解析结果）。 */
/** 部门（主程序通讯录顺序，level 是层级，顶级为 0） */
export interface DeptLite {
  id: number
  name: string
  parent_id: number
  level: number
}

export interface UserLite {
  userid: number
  nickname: string
  email?: string
  /** 头像地址（主程序 userimg，可能为空）。 */
  avatar?: string
}

/**
 * 上传附件（插件本地存储，参考 crm）：文件落在插件数据目录，库内只存访问信息。
 * url 形如 /apps/approve/api/uploads/<uuid>，可直接用于 <img> 或下载。
 */
export interface Attachment {
  name: string
  url: string
  size: number
  mime: string
}

/** 上传接口返回值（与 Attachment 同构）。 */
export type UploadResult = Attachment

/** 评论/审批意见附带的图片（存于 proc_event.attachments JSON），与 Attachment 同构。 */
export type CommentImage = Attachment

// ───────────────────────── 数据库行类型（repo 层返回） ─────────────────────────
// 形状与 lib/db.ts migrate() 的表列一一对应（SQLite 用 INTEGER 表布尔，0/1）。

/** proc_def 行（流程定义/模板）。 */
export interface ProcDefRow {
  id: number
  name: string
  category: string
  icon: string | null
  form_schema: string
  flow_nodes: string
  start_scope: string | null
  version: number
  status: string
  sort_order: number
  created_by: number
  created_at: string
  updated_at: string
}

/** proc_inst 行（流程实例，含同构运行时字段）。 */
export interface ProcInstRow {
  id: number
  def_id: number
  def_version: number
  title: string
  form_data: string
  initiator_id: number
  dept_id: number | null
  status: string
  state: number
  node_sequence: string
  cur_node_seq_idx: number
  cur_node_id: string | null
  created_at: string
  updated_at: string
  finished_at: string | null
}

/** proc_task 行（审批任务，承载会签计数）。 */
export interface ProcTaskRow {
  id: number
  inst_id: number
  node_id: string
  node_seq_idx: number
  node_name: string | null
  approve_mode: string
  assignee_id: number | null
  total_approvers: number
  pending_count: number
  agree_count: number
  is_finished: number
  state: string
  comment: string | null
  due_at: string | null
  acted_at: string | null
  created_at: string
}

/** proc_actor 行（参与人/抄送/加签）。 */
export interface ProcActorRow {
  id: number
  inst_id: number
  task_id: number | null
  node_seq_idx: number
  userid: number
  role: string
  action: string
  comment: string | null
  is_system: number
  created_at: string
}

/** proc_event 行（操作流水/时间线）。attachments 由 repo 从 JSON 列解析后给出。 */
export interface ProcEventRow {
  id: number
  inst_id: number
  task_id: number | null
  actor_id: number
  action: string
  remark: string | null
  /** 评论/意见附带的图片（解析自 attachments JSON 列）。 */
  attachments?: Array<CommentImage> | null
  created_at: string
}

/** proc_attachment 行（附件）。 */
export interface ProcAttachmentRow {
  id: number
  inst_id: number
  field_key: string | null
  file_id: number | null
  local_path: string | null
  url: string | null
  name: string | null
  size: number | null
  ext: string | null
  mime: string | null
  uploaded_by: number
  created_at: string
}

// ───────────────────────── API 响应视图类型（前端用） ─────────────────────────

/** 列表项摘要（GET /api/insts 返回项）。 */
export interface InstSummary {
  id: number
  def_id: number
  title: string
  initiator_id: number
  status: string
  state: number
  cur_node_id: string | null
  created_at: string
  updated_at: string
  finished_at: string | null
}

/** 模板列表项（GET /api/defs）。 */
export interface DefSummary {
  id: number
  name: string
  category: string
  icon: string | null
  version: number
  sort_order: number
}

/** 模板分类大栏（GET /api/categories）。 */
export interface CategoryItem {
  code: string
  /** 自定义名称；null 表示内置分类尚未改名，展示时按默认词条翻译。 */
  name: string | null
  sort_order: number
}

/** 流程进度节点（node_sequence 的前端视图，NodeInfo 子集）。 */
export interface FlowStepNode {
  nodeId: string
  /** start / approver / notifier。 */
  type: string
  name?: string
  /** or 或签 / cosign 会签 / sequence 依次（approver 有意义）。 */
  approveMode?: string
  settype?: string
  /** 展开定死的审批/抄送人 id。 */
  approverIds: Array<number>
  isSystem: boolean
}

/** 审批单详情（GET /api/insts/:id）。 */
export interface InstDetail {
  can_void: boolean
  can_delete: boolean
  inst: InstSummary & { def_version: number; dept_id: number | null }
  form_schema: FormSchema
  form_data: Record<string, unknown>
  events: Array<ProcEventRow>
  tasks: Array<ProcTaskRow>
  active_task: ProcTaskRow | null
  actors: Array<ProcActorRow>
  /** 展开后的线性流程（含未到节点），用于详情页流程进度图。 */
  flow: Array<FlowStepNode>
  /** 当前指针（= flow 索引）。 */
  cur_node_seq_idx: number
  can_act: boolean
  is_initiator: boolean
}

/** proc_msg 行（待办-消息映射）。 */
export interface ProcMsgRow {
  id: number
  inst_id: number
  task_id: number | null
  userid: number
  dialog_id: number | null
  msg_id: number | null
  kind: string
  created_at: string
}
