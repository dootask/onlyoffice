import { randomUUID } from 'node:crypto'
import { getDb } from '#/lib/db'
import { groupOf } from '#/lib/categories'
import type { CategoryItem } from '#/lib/types'

/** 列出全部模板分类（按 sort_order 升序）。 */
export function listCategories(): Array<CategoryItem> {
  return getDb()
    .prepare(
      'SELECT code, name, sort_order FROM proc_category ORDER BY sort_order ASC, rowid ASC',
    )
    .all() as Array<CategoryItem>
}

export interface SaveCategoryInput {
  /** 已有分类传原 code；新建分类留空由服务端生成唯一 code。 */
  code?: string
  /** 自定义名称；null 表示内置分类保持默认多语言词条。 */
  name: string | null
}

/**
 * 批量保存分类配置（新增/改名/排序/删除）：
 * - 单事务原子替换 proc_category；
 * - 若删除了已有分类，将其下模板（含旧细分码映射到的模板）统一改归 other。
 */
export function saveCategories(
  items: ReadonlyArray<SaveCategoryInput>,
): Array<CategoryItem> {
  const db = getDb()
  const run = db.transaction(() => {
    const existing = listCategories()
    const oldCodes = new Set(existing.map((c) => c.code))

    const normalized: Array<{ code: string; name: string | null; sort: number }> =
      items.map((item, idx) => {
        const code =
          item.code && item.code.trim()
            ? item.code.trim()
            : `cat_${randomUUID().replace(/-/g, '').slice(0, 10)}`
        return {
          code,
          name: item.name && item.name.trim() ? item.name.trim() : null,
          sort: (idx + 1) * 10,
        }
      })

    const nextCodes = new Set(normalized.map((c) => c.code))
    const removedCodes = new Set(
      [...oldCodes].filter((c) => !nextCodes.has(c) && c !== 'other'),
    )

    if (removedCodes.size > 0) {
      const defs = db
        .prepare('SELECT id, category FROM proc_def')
        .all() as Array<{ id: number; category: string }>
      const reassign = db.prepare(
        `UPDATE proc_def SET category = 'other', updated_at = datetime('now') WHERE id = ?`,
      )
      for (const d of defs) {
        const mapped = groupOf(d.category, oldCodes)
        if (removedCodes.has(d.category) || removedCodes.has(mapped)) {
          reassign.run(d.id)
        }
      }
    }

    db.prepare('DELETE FROM proc_category').run()
    const insert = db.prepare(
      'INSERT INTO proc_category (code, name, sort_order) VALUES (?, ?, ?)',
    )
    for (const c of normalized) {
      insert.run(c.code, c.name, c.sort)
    }
  })
  run()
  return listCategories()
}
