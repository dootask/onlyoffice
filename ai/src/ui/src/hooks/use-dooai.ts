import { useCallback, useEffect, useRef, useState } from "react"

import type { Sources } from "./use-sources"
import { gateway, openCheckout, provision, withReason, type AccountOverview } from "@/lib/gateway"
import { useI18n } from "@/lib/i18n-context"
import { dooaiModelUpdates, fetchModels, missingForFetch, type Settings } from "@/lib/source-settings"
import { useFeedback } from "@/lib/use-feedback"

// 上次看到的套餐和积分：应用关着时升级或积分状态变化，下次打开立即同步模型。不存令牌
const LAST_SEEN_KEY = "dooai:last-seen"
// 上次自动同步模型列表的时间（毫秒），与后端 30 分钟冷却保持一致
const LAST_SYNC_KEY = "dooai:last-model-sync"
const MODEL_SYNC_INTERVAL = 30 * 60 * 1000
const PROVISION_ATTEMPTS = 3
const PROVISION_BACKOFF = 800

// 模型编辑抽屉打开期间暂停后台自动同步，避免覆盖管理员正在编辑的列表
let editingModelsCount = 0

export const pauseDooaiModelSync = () => {
  editingModelsCount++
  let released = false
  return () => {
    if (released) return
    released = true
    editingModelsCount = Math.max(0, editingModelsCount - 1)
  }
}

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

const readLastSyncAt = (): number => {
  try {
    const raw = Number(localStorage.getItem(LAST_SYNC_KEY) ?? "0")
    return Number.isFinite(raw) ? raw : 0
  } catch {
    return 0
  }
}

const writeLastSyncAt = (at = Date.now()) => {
  try {
    localStorage.setItem(LAST_SYNC_KEY, String(at))
  } catch {
    // 隐私模式下忽略
  }
}

/** 按令牌能用的模型算出要同步进列表的改动；拉不到模型时不改列表 */
const modelUpdates = async (settings: Settings): Promise<{ ok: boolean; updates: Settings }> => {
  if (missingForFetch("dooai", settings)) return { ok: false, updates: {} }
  try {
    return { ok: true, updates: dooaiModelUpdates(settings, await fetchModels("dooai", settings)) }
  } catch (error) {
    console.error("Failed to sync Doo AI models", error)
    return { ok: false, updates: {} }
  }
}

export const useDooai = ({ saved, savePartial, dirty }: Sources) => {
  const { t } = useI18n()
  const { showError } = useFeedback()
  const [overview, setOverview] = useState<AccountOverview | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [buying, setBuying] = useState(false)

  const token = saved?.dooai_key ?? ""
  const latest = useRef({ saved, token, dirty })
  latest.current = { saved, token, dirty }
  const syncing = useRef(false)
  const provisionTried = useRef(false)
  const boughtRef = useRef(false)

  const syncModels = useCallback(
    async ({ force = false }: { force?: boolean } = {}) => {
      const settings = latest.current.saved
      if (!settings || syncing.current) return
      if (!force) {
        if (editingModelsCount > 0 || latest.current.dirty("dooai")) return
        if (Date.now() - readLastSyncAt() < MODEL_SYNC_INTERVAL) return
      }
      syncing.current = true
      const currentToken = latest.current.token
      try {
        const { ok, updates } = await modelUpdates(settings)
        if (!ok || currentToken !== latest.current.token) return
        if (!force && (editingModelsCount > 0 || latest.current.dirty("dooai"))) return
        writeLastSyncAt()
        if (Object.keys(updates).length) await savePartial("dooai", updates)
      } catch (error) {
        console.error("Failed to save Doo AI models", error)
      } finally {
        syncing.current = false
      }
    },
    [savePartial],
  )

  /** 读一次账号和额度，返回失败原因，成功为 null */
  const load = useCallback(
    async (syncMode: "auto" | "force" | "skip" = "auto") => {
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
      if (syncMode !== "skip") {
        const entitlementChanged = Boolean(seen && (seen.code !== code || (seen.credit <= 0) !== (credit <= 0)))
        void syncModels({ force: syncMode === "force" || entitlementChanged })
      }
      return null
    },
    [syncModels],
  )

  useEffect(() => {
    setOverview(null)
    setFailure(null)
    if (token) void load()
  }, [token, load])

  useEffect(() => {
    const refreshAfterPurchase = () => {
      if (!boughtRef.current || document.visibilityState !== "visible") return
      boughtRef.current = false
      void load("force")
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
      const { ok, updates } = await modelUpdates({ ...latest.current.saved, ...values })
      if (ok) writeLastSyncAt()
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
    const reason = await load("skip")
    if (reason !== null) showError(new Error(withReason(t("account.loadFailed"), reason)), t("account.loadFailed"))
    await syncModels({ force: true })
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
