import { useCallback, useEffect, useRef, useState } from "react"

import { errorText } from "./errors"
import { useI18n } from "./i18n-context"

/** 进页面时读一次、可以手动重读的数据；失败时 data 保持原样（没读到过就是 null） */
export const useResource = <T,>(load: () => Promise<T>) => {
  const { t } = useI18n()
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState("")
  const loadRef = useRef(load)
  loadRef.current = load
  const textRef = useRef(t)
  textRef.current = t

  const reload = useCallback(async () => {
    setError("")
    try {
      setData(await loadRef.current())
    } catch (reason) {
      setError(errorText(reason, textRef.current("common.loadFailed")))
    }
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  return { data, setData, error, reload }
}
