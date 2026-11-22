import { useCallback, useEffect, useRef, useState } from "react"

import type { Sources } from "./use-sources"
import { gateway, openCheckout, provision, withReason, type AccountOverview } from "@/lib/gateway"
import { useI18n } from "@/lib/i18n-context"
import { dooaiModelUpdates, fetchModels, missingForFetch, type Settings } from "@/lib/source-settings"
import { useFeedback } from "@/lib/use-feedback"

// 上次看到的套餐和积分：应用关着时升级或买了积分，下次打开也能补上模型。不存令牌
const LAST_SEEN_KEY = "dooai:last-seen"
const PROVISION_ATTEMPTS = 3
const PROVISION_BACKOFF = 800

interface LastSeen {
  code: string
  credit: number
}

const readLastSeen = (): LastSeen | null => {
  try {
    return JSON.parse(localStorage.getItem(LAST_SEEN_KEY) ?? "null")
  } catch {
    return null
  }
}

const writeLastSeen = (seen: LastSeen) => {
  try {
    localStorage.setItem(LAST_SEEN_KEY, JSON.stringify(seen))
  } catch {
    // 隐私模式下写不进去，只影响自动补模型
  }
}

/** 按令牌能用的模型算出要补进列表的改动；拉不到模型时不改列表 */
const modelUpdates = async (settings: Settings): Promise<Settings> => {
  if (missingForFetch("dooai", settings)) return {}
  try {
    return dooaiModelUpdates(settings, await fetchModels("dooai", settings))
  } catch (error) {
    console.error("Failed to sync Doo AI models", error)
    return {}
  }
}

export const useDooai = ({ saved, savePartial }: Sources) => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const [overview, setOverview] = useState<AccountOverview | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [buying, setBuying] = useState(false)

  const token = saved?.dooai_key ?? ""
  const latest = useRef({ saved, token })
  latest.current = { saved, token }
  const syncing = useRef(false)
  const provisionTried = useRef(false)
  const boughtRef = useRef(false)

  const syncModels = useCallback(async () => {
    const settings = latest.current.saved
    if (!settings || syncing.current) return
    syncing.current = true
    try {
      const updates = await modelUpdates(settings)
      if (Object.keys(updates).length) await savePartial("dooai", updates)
    } catch (error) {
      console.error("Failed to save Doo AI models", error)
    } finally {
      syncing.current = false
    }
  }, [savePartial])

  /** 读一次账号和额度，返回失败原因，成功为 null */
  const load = useCallback(async () => {
    const current = latest.current.token
    if (!current) return null
    const result = await gateway<AccountOverview>("/overview", { token: current })
    // 期间换了账号或退出，这次的结果作废
    if (current !== latest.current.token) return null
    if (!result.ok || !result.data) {
      setFailure(result.message)
      return result.message
    }
    setFailure(null)
    setOverview(result.data)
    const seen = readLastSeen()
    const code = result.data.plan.code
    const credit = result.data.credit.balance
    writeLastSeen({ code, credit })
    // 只增不删：积分用完不会移除模型
    if (seen && (seen.code !== code || (seen.credit <= 0 && credit > 0))) void syncModels()
    return null
  }, [syncModels])

  useEffect(() => {
    setOverview(null)
    setFailure(null)
    if (token) void load()
  }, [token, load])

  useEffect(() => {
    const refreshAfterPurchase = () => {
      if (!boughtRef.current || document.visibilityState !== "visible") return
      boughtRef.current = false
      void load()
    }
    window.addEventListener("focus", refreshAfterPurchase)
    document.addEventListener("visibilitychange", refreshAfterPurchase)
    return () => {
      window.removeEventListener("focus", refreshAfterPurchase)
      document.removeEventListener("visibilitychange", refreshAfterPurchase)
    }
  }, [load])

  /** 换成这个令牌：连同它能用的模型一次存下 */
  const auth = useCallback(
    async (nextToken: string, baseUrl: string) => {
      const values: Settings = { dooai_key: nextToken }
      if (baseUrl) values.dooai_base_url = baseUrl
      const updates = await modelUpdates({ ...latest.current.saved, ...values })
      await savePartial("dooai", { ...values, ...updates })
    },
    [savePartial],
  )

  // 装好即用：第一次读完设置还没有令牌就静默开通一次；退出登录后不再自动开通
  useEffect(() => {
    if (!saved || provisionTried.current) return
    provisionTried.current = true
    if (saved.dooai_key) return
    void (async () => {
      for (let attempt = 1; attempt <= PROVISION_ATTEMPTS; attempt++) {
        // 期间已经手动登录或开通
        if (latest.current.token) return
        const result = await provision()
        if (result.token && !latest.current.token) {
          await auth(result.token, result.baseUrl)
          return
        }
        if (attempt < PROVISION_ATTEMPTS) await new Promise((done) => setTimeout(done, PROVISION_BACKOFF * attempt))
      }
    })().catch((error) => console.error("Failed to provision Doo AI", error))
  }, [saved, auth])

  const refresh = async () => {
    const reason = await load()
    if (reason !== null) showError(new Error(withReason(t("account.loadFailed"), reason)), t("account.loadFailed"))
    await syncModels()
  }

  const buy = async () => {
    setBuying(true)
    try {
      await openCheckout(token)
      boughtRef.current = true
    } catch (error) {
      showError(error, t("sources.checkoutFailed"))
    } finally {
      setBuying(false)
    }
  }

  return {
    token,
    overview,
    failed: failure !== null,
    buying,
    auth,
    logout: () => savePartial("dooai", { dooai_key: "" }),
    refresh,
    buy,
  }
}

export type Dooai = ReturnType<typeof useDooai>
