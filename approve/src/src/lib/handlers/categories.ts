import { badRequest, forbidden, ok, readJson, requireUser } from '#/lib/auth'
import {
  categoryDisplayName,
  groupLabelKey,
  isBuiltinCategoryCode,
} from '#/lib/categories'
import { serverT } from '#/lib/i18n/server'
import { listCategories, saveCategories } from '#/lib/repo/categories'
import type { SaveCategoryInput } from '#/lib/repo/categories'

const MAX_CATEGORIES = 50
const MAX_NAME_LENGTH = 30
const CODE_RE = /^[a-zA-Z0-9_-]{1,40}$/

/** GET /api/categories → 返回全部模板分类大栏（按 sort_order 升序）。 */
export async function listCategoriesHandler(
  request: Request,
): Promise<Response> {
  const auth = await requireUser(request)
  if (auth instanceof Response) return auth
  return ok({ items: listCategories() })
}

interface RawCategoryInput {
  code?: unknown
  name?: unknown
}

/** PUT /api/admin/categories → 管理员批量保存分类（新增/改名/排序/删除）。 */
export async function saveCategoriesHandler(
  request: Request,
): Promise<Response> {
  const t = serverT(request)
  const auth = await requireUser(request)
  if (auth instanceof Response) return auth
  if (!auth.isAdmin) return forbidden(t('server.err.adminOnlyTemplates'))

  const body = await readJson<{ items?: unknown }>(request)
  if (!body || !Array.isArray(body.items) || body.items.length === 0) {
    return badRequest(t('server.err.categoryListRequired'))
  }
  if (body.items.length > MAX_CATEGORIES) {
    return badRequest(
      t('server.err.categoryTooMany', { max: MAX_CATEGORIES }),
    )
  }

  const existingMap = new Map(listCategories().map((c) => [c.code, c]))
  const seenCodes = new Set<string>()
  const seenLabels = new Set<string>()
  const prepared: Array<SaveCategoryInput> = []
  let hasOther = false

  for (const raw of body.items as Array<unknown>) {
    if (!raw || typeof raw !== 'object') {
      return badRequest(t('server.err.badBody'))
    }
    const item = raw as RawCategoryInput
    const codeRaw = typeof item.code === 'string' ? item.code.trim() : ''
    if (codeRaw) {
      if (!CODE_RE.test(codeRaw)) {
        return badRequest(t('server.err.categoryInvalidCode'))
      }
      if (seenCodes.has(codeRaw)) {
        return badRequest(t('server.err.categoryDuplicate'))
      }
      seenCodes.add(codeRaw)
      if (codeRaw === 'other') hasOther = true
    }

    const nameRaw = typeof item.name === 'string' ? item.name.trim() : ''
    let storedName: string | null = nameRaw || null

    if (codeRaw && isBuiltinCategoryCode(codeRaw)) {
      // 未改名过的内置分类如果提交的名称仍等于当前语言的默认名称，保持 null 以保留多语言翻译。
      const prev = existingMap.get(codeRaw)
      const defaultLabel = t(groupLabelKey(codeRaw))
      if (!nameRaw) {
        storedName = null
      } else if (prev && prev.name === null && nameRaw === defaultLabel) {
        storedName = null
      }
    } else if (!storedName) {
      return badRequest(t('server.err.categoryNameRequired'))
    }

    if (storedName && storedName.length > MAX_NAME_LENGTH) {
      return badRequest(
        t('server.err.categoryNameTooLong', { max: MAX_NAME_LENGTH }),
      )
    }

    const effectiveLabel = categoryDisplayName(
      { code: codeRaw || 'custom', name: storedName },
      t,
    ).toLowerCase()
    if (seenLabels.has(effectiveLabel)) {
      return badRequest(t('server.err.categoryDuplicate'))
    }
    seenLabels.add(effectiveLabel)

    prepared.push({
      code: codeRaw || undefined,
      name: storedName,
    })
  }

  if (!hasOther) {
    return badRequest(t('server.err.categoryOtherRequired'))
  }

  const saved = saveCategories(prepared)
  return ok({ items: saved })
}
