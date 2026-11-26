import { useEffect, useState } from 'react'
import { api } from '#/lib/api'
import type { DeptLite } from '#/lib/types'

// 部门不多且很少变，整个页面只取一次；失败了下次用到再取。
let cached: Array<DeptLite> | null = null
let loading: Promise<Array<DeptLite>> | null = null

function loadDepts(): Promise<Array<DeptLite>> {
  loading ??= api<Array<DeptLite>>('/depts')
    .then((list) => (cached = list))
    .catch((e: unknown) => {
      loading = null
      throw e
    })
  return loading
}

/** 主程序全部部门（通讯录顺序）；enabled=false 时不发请求。返回 null 表示还在取 */
export function useDepts(enabled = true): {
  depts: Array<DeptLite> | null
  failed: boolean
} {
  const [depts, setDepts] = useState(cached)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!enabled || cached) return
    let cancelled = false
    setFailed(false)
    loadDepts()
      .then((list) => !cancelled && setDepts(list))
      .catch(() => !cancelled && setFailed(true))
    return () => {
      cancelled = true
    }
  }, [enabled])
  return { depts: depts ?? cached, failed }
}
