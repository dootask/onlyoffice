// 模板分类分组：用于「发起申请」宫格按组归类（默认假勤/行政/财务/人事/其他，管理员可自定义）。
// proc_def.category 既可能是分组码（含自定义分类码），也可能是旧的细分码
// （迁移/内置：vacate/overtime/travel/reimburse/review/custom），统一映射到分组。

import type { MsgKey } from '#/lib/i18n/messages'
import type { TFunc } from '#/lib/i18n/translate'
import type { CategoryItem } from '#/lib/types'

export interface CategoryGroup {
  code: string
  /** 分组名词条 key，渲染时由调用方用 t(labelKey) 取译文。 */
  labelKey: MsgKey
}

export const CATEGORY_GROUPS: ReadonlyArray<CategoryGroup> = [
  { code: 'attendance', labelKey: 'category.attendance' },
  { code: 'admin', labelKey: 'category.admin' },
  { code: 'finance', labelKey: 'category.finance' },
  { code: 'hr', labelKey: 'category.hr' },
  { code: 'other', labelKey: 'category.other' },
]

export const DEFAULT_CATEGORIES: ReadonlyArray<CategoryItem> =
  CATEGORY_GROUPS.map((g, i) => ({
    code: g.code,
    name: null,
    sort_order: (i + 1) * 10,
  }))

const GROUP_CODES = new Set(CATEGORY_GROUPS.map((g) => g.code))

const BUILTIN_LABEL_MAP: ReadonlyMap<string, MsgKey> = new Map(
  CATEGORY_GROUPS.map((g) => [g.code, g.labelKey]),
)

// 旧细分类目 → 分组。
const FINE_TO_GROUP: Record<string, string> = {
  vacate: 'attendance',
  overtime: 'attendance',
  travel: 'attendance',
  外出: 'attendance',
  reimburse: 'finance',
  expense: 'finance',
  review: 'other',
  custom: 'other',
}

/** 是否为内置默认分类码。 */
export function isBuiltinCategoryCode(code: string): boolean {
  return BUILTIN_LABEL_MAP.has(code)
}

/** 把模板的 category 归一化到当前有效分组码，未知归入 other。 */
export function groupOf(
  category: string | null | undefined,
  knownCodes?: ReadonlySet<string>,
): string {
  if (!category) return 'other'
  if (knownCodes) {
    if (knownCodes.has(category)) return category
    const mapped = FINE_TO_GROUP[category]
    if (mapped && knownCodes.has(mapped)) return mapped
    return 'other'
  }
  if (GROUP_CODES.has(category)) return category
  return FINE_TO_GROUP[category] ?? 'other'
}

/** 分组码 → 内置分组名词条 key（未知归入 other）。调用方用 t(...) 取译文。 */
export function groupLabelKey(code: string): MsgKey {
  return BUILTIN_LABEL_MAP.get(code) ?? 'category.other'
}

/** 单个分类的展示名：优先管理员自定义名称，否则内置分类走多语言词条。 */
export function categoryDisplayName(
  cat: Pick<CategoryItem, 'code' | 'name'>,
  t: TFunc,
): string {
  const custom = cat.name?.trim()
  if (custom) return custom
  const key = BUILTIN_LABEL_MAP.get(cat.code)
  return key ? t(key) : cat.code
}

/** 把模板的原始 category 字段解析为展示名（兼容旧细分码与自定义分类）。 */
export function resolveCategoryLabel(
  rawCategory: string | null | undefined,
  categories: ReadonlyArray<CategoryItem>,
  t: TFunc,
): string {
  const list = categories.length > 0 ? categories : DEFAULT_CATEGORIES
  const knownCodes = new Set(list.map((c) => c.code))
  const groupCode = groupOf(rawCategory, knownCodes)
  const found = list.find((c) => c.code === groupCode)
  if (found) return categoryDisplayName(found, t)
  return t(groupLabelKey(groupCode))
}
