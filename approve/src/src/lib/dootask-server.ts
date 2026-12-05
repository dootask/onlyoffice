import type { DeptLite, UserLite } from '#/lib/types'

// 服务端用 DooTask Node SDK 与主程序交互：反查当前用户真实身份、解析昵称、
// 上传文件、按身份解析角色成员、用「审批」机器人发待办卡片等。
// 生产环境主程序地址为服务名 http://nginx；本地/独立模式无法连通时优雅降级。

const SERVER = process.env.DOOTASK_SERVER || 'http://nginx'
const cache = new Map<number, UserLite>()

/**
 * 把服务端取到的 userimg 规范化为浏览器（iframe 同域）可加载的地址。
 * 服务端经 http://nginx 反查得到的 userimg 常是内部源绝对地址（http://nginx/...）或
 * `{{RemoteURL}}` 占位，浏览器加载不到；剥成同域 root-relative `/...` 即可（与前端 getUserInfo 一致）。
 * 已是公网绝对地址 / 协议相对 / data: 则原样保留。
 */
function normalizeAvatar(raw?: string): string | undefined {
  if (!raw) return undefined
  let s = raw.trim()
  if (!s) return undefined
  s = s.replace(/^\{\{RemoteURL\}\}\/?/, '/')
  // 剥掉内部 origin（DOOTASK_SERVER 配置源 + 常见内部主机）→ 同域 root-relative。
  const serverOrigin = SERVER.replace(/\/+$/, '')
  if (serverOrigin && s.startsWith(serverOrigin))
    s = s.slice(serverOrigin.length)
  s = s.replace(/^https?:\/\/(nginx|localhost|127\.0\.0\.1)(:\d+)?/i, '')
  return s || undefined
}

// DooTaskClient 暴露通用 get/post（应用令牌以 Authorization: Bearer 发送、解包 data）与部分类型化方法。
// 这里只声明用到的，避免与 SDK 类型耦合。
type DTClient = {
  get: <T = unknown>(api: string, params?: unknown) => Promise<T>
  post: <T = unknown>(api: string, body?: unknown) => Promise<T>
  sendBotMessage: <T = unknown>(message: {
    userid: number
    text: string
    bot_type?: string
    bot_name?: string
    silence?: boolean
  }) => Promise<T>
  getUserBasic: (userid: number) => Promise<{
    userid: number
    nickname?: string
    email?: string
    userimg?: string
    department?: Array<number>
  }>
  getUsersBasic: (userids: Array<number>) => Promise<
    Array<{
      userid: number
      nickname?: string
      email?: string
      userimg?: string
      department?: Array<number>
    }>
  >
  getUserInfo: (noCache?: boolean) => Promise<{
    userid: number
    identity?: Array<string>
    nickname?: string
    email?: string
    department?: Array<number>
    [k: string]: unknown
  }>
  getUserDepartments: () => Promise<
    Array<{
      id: number
      name: string
      parent_id: number
      owner_userid: number
    }>
  >
}

/** 用给定 token 构造一个 DooTaskClient；SDK 不可用时返回 null。 */
export async function makeClient(token: string): Promise<DTClient | null> {
  try {
    const mod = await import('@dootask/tools')
    const Ctor = (
      mod as unknown as { DooTaskClient: new (o: unknown) => DTClient }
    ).DooTaskClient
    return new Ctor({ token, server: SERVER, timeoutMs: 8000 })
  } catch {
    return null
  }
}

/**
 * 用请求里的应用令牌反查主程序，确认令牌背后的真实用户身份。
 * 这是服务端鉴权的信任根。
 * - token 无效 / 主程序不可达 / SDK 缺失 → 返回 null（调用方应拒绝请求）。
 */
export async function verifyUserToken(
  token: string,
): Promise<{
  userid: number
  nickname: string
  email?: string
  identity?: Array<string>
} | null> {
  try {
    const client = await makeClient(token)
    if (!client) return null
    const u = await client.getUserInfo(true)
    const userid = Number(u.userid)
    if (!Number.isFinite(userid) || userid <= 0) return null
    return {
      userid,
      nickname: u.nickname || `用户#${userid}`,
      email: u.email,
      identity: Array.isArray(u.identity) ? u.identity : [],
    }
  } catch {
    return null
  }
}

/**
 * 取当前 token 用户的首选部门 id（用于 engine.start 的 Starter.deptId，
 * 供 settype=leader 节点解析主管）。无部门/不可达 → null。
 */
export async function getUserPrimaryDept(
  token: string | null,
): Promise<number | null> {
  if (!token) return null
  try {
    const client = await makeClient(token)
    if (!client) return null
    const u = await client.getUserInfo(true)
    const dept = u.department
    if (Array.isArray(dept) && dept.length > 0 && Number.isFinite(dept[0])) {
      return dept[0]
    }
    return null
  } catch {
    return null
  }
}

/**
 * 批量解析用户昵称。token 是请求里的应用令牌。
 * 任意失败项回退为占位昵称，绝不抛错阻塞主流程。
 */
export async function resolveUsers(
  ids: Array<number>,
  token: string | null,
): Promise<Record<number, UserLite>> {
  const result: Record<number, UserLite> = {}
  const missing: Array<number> = []
  for (const id of ids) {
    if (cache.has(id)) result[id] = cache.get(id)!
    else missing.push(id)
  }

  if (missing.length && token) {
    const client = await makeClient(token)
    if (client) {
      await Promise.all(
        missing.map(async (id) => {
          try {
            const u = await client.getUserBasic(id)
            const lite: UserLite = {
              userid: id,
              nickname: u.nickname || `用户#${id}`,
              email: u.email,
              avatar: normalizeAvatar(u.userimg),
            }
            cache.set(id, lite)
            result[id] = lite
          } catch {
            result[id] = { userid: id, nickname: `用户#${id}` }
          }
        }),
      )
    }
  }

  for (const id of missing) {
    if (!(id in result)) result[id] = { userid: id, nickname: `用户#${id}` }
  }
  return result
}

// ───────────────────────── 角色：按主程序身份解析成员 ─────────────────────────

/**
 * 按「身份标识」解析角色成员（GET /api/users/lists?keys[identity]=...）。
 * 主程序无独立的「角色」实体，角色 = users.identity（如 admin）。本工程的
 * settype=role 节点的 roleIds 即一组 identity 字符串；此处逐一查名单并去重合并。
 * 任意失败回退为空，不抛错（节点按无审批人跳过）。
 */
export async function resolveRoleMembers(
  identities: Array<string>,
  token: string | null,
): Promise<Array<number>> {
  if (identities.length === 0 || !token) return []
  const client = await makeClient(token)
  if (!client) return []
  const set = new Set<number>()
  await Promise.all(
    identities.map(async (identity) => {
      if (!identity) return
      try {
        const res = await client.get<{
          data?: Array<{ userid?: number }>
        }>('/api/users/lists', {
          keys: { identity },
          pagesize: 100,
        })
        const rows = Array.isArray(res.data) ? res.data : []
        for (const r of rows) {
          const uid = Number(r.userid)
          if (Number.isFinite(uid) && uid > 0) set.add(uid)
        }
      } catch (e) {
        console.error(
          '[approve] resolveRoleMembers failed:',
          (e as Error).message,
        )
      }
    }),
  )
  return [...set]
}

// ───────────────────────── 部门 ─────────────────────────

/**
 * 取主程序全部部门（GET /api/contacts/departments，普通成员可调），按通讯录树的顺序平铺。
 * 不可达时返回空数组。
 */
export async function fetchDepartments(
  token: string | null,
): Promise<Array<DeptLite>> {
  if (!token) return []
  try {
    const client = await makeClient(token)
    if (!client) return []
    const res = await client.get<{
      departments?: Array<Partial<DeptLite>>
    }>('/api/contacts/departments')
    return (res.departments ?? [])
      .map((d) => ({
        id: Number(d.id),
        name: String(d.name ?? ''),
        parent_id: Number(d.parent_id) || 0,
        level: Number(d.level) || 0,
      }))
      .filter((d) => Number.isFinite(d.id) && d.name)
  } catch {
    return []
  }
}

/** 部门 id→名称映射（导出用） */
export async function fetchDepartmentNames(
  token: string | null,
): Promise<Map<number, string>> {
  return new Map((await fetchDepartments(token)).map((d) => [d.id, d.name]))
}

// ───────────────────────── 审批机器人：私聊发待办卡片 ─────────────────────────

/**
 * 用「审批」机器人（approval-alert，旧审批系统同款）向某用户发一条 markdown 卡片。
 * 直接用 @dootask/tools 的 client.sendBotMessage（内部走 /api/dialog/msg/sendbot，
 * 以操作人 token 鉴权、botGetOrCreate('approval-alert') 身份发 type=md），不自建机器人。
 * 失败返回 null，绝不抛错。
 */
export async function sendApprovalCard(
  toUserId: number,
  text: string,
  operatorToken: string | null,
): Promise<{ dialogId: number | null; msgId: number | null } | null> {
  if (!operatorToken) return null
  try {
    const client = await makeClient(operatorToken)
    if (!client) return null
    const res = await client.sendBotMessage<{
      id?: number
      dialog_id?: number
    }>({ userid: toUserId, text, bot_type: 'approval-alert' })
    return {
      dialogId: Number(res.dialog_id) || null,
      msgId: Number(res.id) || null,
    }
  } catch (e) {
    console.error('[approve] sendApprovalCard failed:', (e as Error).message)
    return null
  }
}

/**
 * 拼一条「点开审批详情」的卡片（markdown 引用行）。点击后主程序打开审批中心（home 入口，和应用中心打开的是同一个窗口），
 * 地址带 ?detail=&from=，首页直接跳到详情，返回回到 from 列表。
 * 旧消息里的卡片走 details 入口（单独的详情窗口），config.yml 里保留着。
 */
export function buildDetailCard(
  instId: number,
  label: string,
  from: string,
): string {
  const query = JSON.stringify({ detail: instId, from })
  return `> <div class="open-micro-app" data-app-id="approve" data-app-key="home" data-app-query='${query}'>${label}</div>`
}
