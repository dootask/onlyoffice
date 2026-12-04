import {
  badRequest,
  forbidden,
  getRequestToken,
  notFound,
  ok,
  readJson,
  requireUser,
} from '#/lib/auth'
import { getDb } from '#/lib/db'
import { createEngine, EngineError } from '#/lib/engine'
import { serverT } from '#/lib/i18n/server'
import { listAttachmentsByInst } from '#/lib/repo/attachments'
import { listEventsByInst } from '#/lib/repo/events'
import { deleteInst, getInst, listAdminInsts } from '#/lib/repo/insts'
import { deleteMsgsByInst } from '#/lib/repo/msgs'
import { extractUploadUrls, removeUploadByUrl } from '#/lib/uploads'
import { instSummary } from './insts'
import { notifyVoided } from './notify'
import { idAfter, lastId, query } from './util'

/** 管理员可彻底删除的审批单状态（防误删审批中或正式生效的单据）。 */
export const DELETABLE_INST_STATUSES: ReadonlySet<string> = new Set([
  'voided',
  'withdrawn',
  'rejected',
])

export async function listAdminInstsHandler(
  request: Request,
): Promise<Response> {
  const t = serverT(request)
  const auth = await requireUser(request)
  if (auth instanceof Response) return auth
  if (!auth.isAdmin) return forbidden(t('adminInst.adminOnly'))
  const positiveInt = (value: string | null, fallback: number) => {
    const n = Number(value)
    return Number.isSafeInteger(n) && n > 0 ? n : fallback
  }
  const result = listAdminInsts({
    keyword: (query(request, 'keyword') ?? '').trim(),
    status: query(request, 'status') ?? '',
    page: positiveInt(query(request, 'page'), 1),
    pageSize: Math.min(100, positiveInt(query(request, 'pageSize'), 20)),
  })
  return ok({ items: result.items.map(instSummary), total: result.total })
}

export async function voidInstHandler(request: Request): Promise<Response> {
  const t = serverT(request)
  const auth = await requireUser(request)
  if (auth instanceof Response) return auth
  if (!auth.isAdmin) return forbidden(t('adminInst.adminOnly'))
  const id = idAfter(request, 'insts')
  if (!id || !getInst(id)) return notFound(t('server.err.instNotFound'))
  const body = await readJson<{ reason?: unknown }>(request)
  if (
    typeof body?.reason !== 'string' ||
    !body.reason.trim() ||
    body.reason.trim().length > 1000
  ) {
    return badRequest(t('engine.voidReasonRequired'))
  }
  const reason = body.reason.trim()
  try {
    createEngine().void(id, auth.userId, reason)
  } catch (e) {
    if (e instanceof EngineError) return badRequest(t(e.key, e.params))
    throw e
  }
  await notifyVoided(id, auth.userId, reason, getRequestToken(request), t)
  return ok({ ok: true })
}

/** 收集该审批单引用的全部本地上传 URL（表单/附件表/事件评论附图）。 */
function collectInstUploadUrls(instId: number, formData: string): Array<string> {
  const urls = new Set<string>()
  for (const url of extractUploadUrls(formData)) urls.add(url)
  for (const att of listAttachmentsByInst(instId)) {
    if (att.url) {
      for (const url of extractUploadUrls(att.url)) urls.add(url)
    }
  }
  for (const ev of listEventsByInst(instId)) {
    if (ev.attachments) {
      for (const img of ev.attachments) {
        for (const url of extractUploadUrls(img.url)) urls.add(url)
      }
    }
  }
  return [...urls]
}

/** 判断某上传 URL 是否仍被其它审批单引用，避免误删共享文件。 */
function isUploadStillReferenced(url: string): boolean {
  const db = getDb()
  const inAttach = db
    .prepare('SELECT 1 FROM proc_attachment WHERE url = ? LIMIT 1')
    .get(url)
  if (inAttach) return true
  const inEvent = db
    .prepare(
      'SELECT 1 FROM proc_event WHERE attachments IS NOT NULL AND instr(attachments, ?) > 0 LIMIT 1',
    )
    .get(url)
  if (inEvent) return true
  const inForm = db
    .prepare('SELECT 1 FROM proc_inst WHERE instr(form_data, ?) > 0 LIMIT 1')
    .get(url)
  return Boolean(inForm)
}

/** DELETE /api/admin/insts/:id → 彻底删除已作废/已撤回/已驳回的审批单及关联数据/附件（仅管理员）。 */
export async function deleteInstHandler(request: Request): Promise<Response> {
  const t = serverT(request)
  const auth = await requireUser(request)
  if (auth instanceof Response) return auth
  if (!auth.isAdmin) return forbidden(t('adminInst.adminOnly'))
  const id = lastId(request)
  if (!id) return notFound(t('server.err.instNotFound'))
  const row = getInst(id)
  if (!row) return notFound(t('server.err.instNotFound'))
  if (!DELETABLE_INST_STATUSES.has(row.status)) {
    return badRequest(t('adminInst.deleteStatusOnly'))
  }

  const uploadUrls = collectInstUploadUrls(id, row.form_data)
  getDb().transaction(() => {
    deleteMsgsByInst(id)
    deleteInst(id)
  })()

  for (const url of uploadUrls) {
    if (!isUploadStillReferenced(url)) {
      removeUploadByUrl(url)
    }
  }
  return ok({ ok: true })
}
