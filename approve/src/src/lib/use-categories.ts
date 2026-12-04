import { useEffect, useState } from 'react'
import { api } from '#/lib/api'
import { DEFAULT_CATEGORIES } from '#/lib/categories'
import type { CategoryItem } from '#/lib/types'

let cached: Array<CategoryItem> | null = null
let loading: Promise<Array<CategoryItem>> | null = null
const listeners = new Set<(items: Array<CategoryItem>) => void>()

function broadcast(items: Array<CategoryItem>) {
  cached = items
  for (const fn of listeners) fn(items)
}

export function fetchCategories(force = false): Promise<Array<CategoryItem>> {
  if (!force && cached) return Promise.resolve(cached)
  if (!force && loading) return loading
  loading = api<{ items: Array<CategoryItem> }>('/categories')
    .then((res) => {
      loading = null
      const items = res.items.length > 0 ? res.items : [...DEFAULT_CATEGORIES]
      broadcast(items)
      return items
    })
    .catch((e: unknown) => {
      loading = null
      throw e
    })
  return loading
}

/** 管理员保存分类后同步刷新全部已挂载视图的分类缓存。 */
export function updateCategoriesCache(items: Array<CategoryItem>): void {
  broadcast(items)
}

/** 获取动态模板分类（按 sort_order 升序），加载中先回退内置默认 5 组避免闪烁。 */
export function useCategories(): {
  categories: Array<CategoryItem>
  loaded: boolean
  refresh: () => Promise<Array<CategoryItem>>
} {
  const [items, setItems] = useState<Array<CategoryItem>>(
    () => cached ?? [...DEFAULT_CATEGORIES],
  )
  const [loaded, setLoaded] = useState(cached !== null)

  useEffect(() => {
    const onUpdate = (next: Array<CategoryItem>) => {
      setItems(next)
      setLoaded(true)
    }
    listeners.add(onUpdate)
    if (!cached) {
      fetchCategories().catch(() => {
        /* 失败保持默认 5 组 */
      })
    } else {
      setItems(cached)
      setLoaded(true)
    }
    return () => {
      listeners.delete(onUpdate)
    }
  }, [])

  return {
    categories: items,
    loaded,
    refresh: () => fetchCategories(true),
  }
}
