import { useEffect, useState, type ReactNode } from "react"
import { ChevronDown, Loader2 } from "lucide-react"
import { toast } from "@dootask/tools"

import { BuyButton } from "./BuyButton"
import { QuotaBars } from "./QuotaBars"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { fieldClass } from "@/components/ui/styles"
import type { Dooai } from "@/hooks/use-dooai"
import {
  gateway,
  gatewayBaseUrl,
  LOW_QUOTA,
  provision,
  siteOrigin,
  tightestBucket,
  withReason,
  type LoginAccount,
} from "@/lib/gateway"
import { useI18n } from "@/lib/i18n-context"
import { useFeedback } from "@/lib/use-feedback"
import { cn } from "@/lib/utils"

const CODE_COOLDOWN = 60

const codeFieldClass = cn(
  fieldClass,
  "flex h-8 items-center focus-within:border-field-focus focus-within:bg-surface pointer-coarse:h-10",
)

const Busy = ({ busy, children }: { busy: boolean; children: ReactNode }) => (
  <>
    {busy && <Loader2 className="animate-spin" />}
    {children}
  </>
)

export const AccountPanel = ({ dooai }: { dooai: Dooai }) => {
  const { t, lang } = useI18n()
  const { showError } = useFeedback()
  const { token, overview, failed } = dooai
  const [mode, setMode] = useState<"view" | "login" | "bind" | "select">("view")
  const [email, setEmail] = useState("")
  const [code, setCode] = useState("")
  const [accounts, setAccounts] = useState<LoginAccount[]>([])
  const [pending, setPending] = useState<"code" | "submit" | "refresh" | null>(null)
  const [cooldown, setCooldown] = useState(0)
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    setMode("view")
    setEmail("")
    setCode("")
    setAccounts([])
  }, [token])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = setTimeout(() => setCooldown(cooldown - 1), 1000)
    return () => clearTimeout(timer)
  }, [cooldown])

  const run = async (kind: "code" | "submit" | "refresh", fallback: string, action: () => Promise<void>) => {
    setPending(kind)
    try {
      await action()
    } catch (error) {
      showError(error, fallback)
    } finally {
      setPending(null)
    }
  }

  const startTrial = () =>
    run("submit", t("account.provisionFailed"), async () => {
      const result = await provision()
      if (!result.token) throw new Error(withReason(t("account.provisionFailed"), result.message))
      await dooai.auth(result.token, result.baseUrl)
    })

  // 先不带 account_id；名下有多个账号时网关返回列表，选了再登一次
  const login = (accountId?: number) =>
    run("submit", t("account.loginFailed"), async () => {
      const baseUrl = await gatewayBaseUrl()
      const result = await gateway<{ gateway_token?: string; need_select?: boolean; accounts?: LoginAccount[] }>(
        "/login",
        { method: "POST", body: { email, code, lang, site_origin: await siteOrigin(), account_id: accountId } },
      )
      if (result.ok && result.data?.gateway_token) {
        await dooai.auth(result.data.gateway_token, baseUrl)
        void toast.success(t("account.loginSuccess"))
      } else if (result.ok && result.data?.need_select && result.data.accounts) {
        setAccounts(result.data.accounts)
        setMode("select")
      } else {
        throw new Error(withReason(t("account.loginFailed"), result.message))
      }
    })

  const sendCode = () =>
    run("code", t("account.sendCodeFailed"), async () => {
      const binding = mode === "bind"
      const result = await gateway("/email/send", {
        method: "POST",
        // 登录时还没有令牌；绑定是协议里的 claim
        token: binding ? token : undefined,
        body: { email, lang, purpose: binding ? "claim" : "login" },
      })
      if (!result.ok) throw new Error(withReason(t("account.sendCodeFailed"), result.message))
      setCooldown(CODE_COOLDOWN)
      void toast.success(t("account.codeSent"))
    })

  const bind = () =>
    run("submit", t("account.bindFailed"), async () => {
      const result = await gateway("/claim", {
        method: "POST",
        token,
        body: { email, code, lang, site_origin: await siteOrigin() },
      })
      if (!result.ok) throw new Error(withReason(t("account.bindFailed"), result.message))
      setMode("view")
      setCode("")
      void toast.success(t("account.bindSuccess"))
      await dooai.refresh()
    })

  // 令牌作废失败也照样清掉本地的，否则拿着失效令牌永远退不出去
  const logout = () =>
    run("submit", t("account.logoutFailed"), async () => {
      const result = await gateway("/logout", { method: "POST", token })
      if (!result.ok && !result.invalidToken) {
        void toast.error(withReason(t("account.logoutFailed"), result.message))
      }
      await dooai.logout()
    })

  const refresh = () => run("refresh", t("account.loadFailed"), dooai.refresh)

  const bucket = tightestBucket(overview)
  const settled = Boolean(token) && !failed && (!bucket || bucket.remaining_ratio >= LOW_QUOTA)
  const open = !settled || expanded || mode !== "view"
  const store = overview?.store
  const plan = overview ? overview.plan.name || (store?.bound ? "" : t("account.trial")) : ""

  return (
    <div className="rounded-2xl bg-block p-4">
      <button
        type="button"
        className="flex w-full items-center gap-2 text-left"
        disabled={!settled}
        aria-expanded={open}
        onClick={() => setExpanded(!expanded)}
      >
        <span className="text-sm font-semibold">{t("account.title")}</span>
        {(!token || plan) && (
          <Badge variant={token && store?.bound ? "default" : "secondary"}>
            {token ? plan : t("account.notSignedIn")}
          </Badge>
        )}
        <span className="min-w-0 flex-1 truncate text-xs text-text-2">
          {!open && bucket && t("quota.remaining", { percent: Math.floor(bucket.remaining_ratio * 100) })}
        </span>
        {settled && <ChevronDown className={cn("h-4 w-4 text-text-3 transition-transform", open && "rotate-180")} />}
      </button>

      {open && (
        <div className="mt-3 space-y-3">
          <p className="text-xs text-text-2">{t("account.privacyNote")}</p>
          {!token && <p className="text-xs text-text-2">{t("account.intro")}</p>}
          {token && failed && <p className="text-xs text-danger-text">{t("account.loadFailed")}</p>}
          {token && store?.bound && (store.email || store.username) && (
            <p className="break-all text-xs text-text-2">
              {t("account.boundTo", { account: store.email || store.username })}
              {overview?.instance_id && <span className="ml-1 font-mono">({overview.instance_id})</span>}
            </p>
          )}
          {token && overview && <QuotaBars overview={overview} />}

          {(mode === "login" || mode === "bind") && (
            <div className="space-y-2">
              <Input
                type="email"
                value={email}
                placeholder={t("account.email")}
                onChange={(event) => setEmail(event.target.value)}
              />
              <div className={codeFieldClass}>
                <Input
                  value={code}
                  placeholder={t("account.code")}
                  className="h-full border-0 bg-transparent focus-visible:bg-transparent pointer-coarse:h-full"
                  onChange={(event) => setCode(event.target.value)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  className="h-full shrink-0 text-primary-text pointer-coarse:h-full"
                  disabled={pending !== null || cooldown > 0 || !email}
                  onClick={() => void sendCode()}
                >
                  <Busy busy={pending === "code"}>{cooldown > 0 ? `${cooldown}s` : t("account.sendCode")}</Busy>
                </Button>
              </div>
            </div>
          )}

          {mode === "select" && (
            <div className="space-y-2">
              <p className="text-xs text-text-2">{t("account.selectTitle")}</p>
              {accounts.map((account) => (
                <Button
                  key={account.id}
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="w-full justify-between"
                  disabled={pending !== null}
                  onClick={() => void login(account.id)}
                >
                  <span>{account.subscription_name || account.subscription_code || t("account.selectFallback")}</span>
                  <span className="font-mono text-xs text-text-2">{account.instance_id}</span>
                </Button>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            {mode !== "view" ? (
              <>
                {mode !== "select" && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={pending !== null || !email || !code}
                    onClick={() => void (mode === "bind" ? bind() : login())}
                  >
                    <Busy busy={pending === "submit"}>
                      {t(mode === "bind" ? "account.bindConfirm" : "account.login")}
                    </Busy>
                  </Button>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pending !== null}
                  onClick={() => setMode(mode === "select" ? "login" : "view")}
                >
                  {t("common.cancel")}
                </Button>
              </>
            ) : token ? (
              <>
                <BuyButton dooai={dooai} />
                {store && !store.bound && (
                  <Button type="button" size="sm" variant="secondary" disabled={pending !== null} onClick={() => setMode("bind")}>
                    {t("account.bind")}
                  </Button>
                )}
                <Button type="button" size="sm" variant="secondary" disabled={pending !== null} onClick={() => void refresh()}>
                  <Busy busy={pending === "refresh"}>{t("account.refresh")}</Busy>
                </Button>
                <Button type="button" size="sm" variant="ghost" disabled={pending !== null} onClick={() => void logout()}>
                  <Busy busy={pending === "submit"}>{t("account.logout")}</Busy>
                </Button>
              </>
            ) : (
              <>
                <Button type="button" size="sm" disabled={pending !== null} onClick={() => void startTrial()}>
                  <Busy busy={pending === "submit"}>{t("account.provision")}</Busy>
                </Button>
                <Button type="button" size="sm" variant="secondary" disabled={pending !== null} onClick={() => setMode("login")}>
                  {t("account.login")}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
