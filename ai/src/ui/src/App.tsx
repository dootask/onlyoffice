import { getUserInfo } from "@dootask/tools"

import { AdminHome } from "@/components/admin/AdminHome"
import { LoadState } from "@/components/layout/LoadState"
import { MemberHome } from "@/components/member/MemberHome"
import { hosted } from "@/lib/dootask"
import { useI18n } from "@/lib/i18n-context"
import { useHostAppearance } from "@/lib/use-host-appearance"
import { useResource } from "@/lib/use-resource"

const loadRole = async () => {
  if (!(await hosted())) return "unhosted"
  const { identity } = await getUserInfo()
  return identity.includes("admin") ? "admin" : "member"
}

const App = () => {
  const { t } = useI18n()
  const ready = useHostAppearance()
  const role = useResource(loadRole)

  if (!ready || (!role.data && !role.error)) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center">
        <div className="loading-indicator" />
      </div>
    )
  }
  if (!role.data) return <LoadState error={role.error} onRetry={role.reload} />
  if (role.data === "unhosted") {
    return <p className="flex h-dvh items-center justify-center text-sm text-text-2">{t("app.unhosted")}</p>
  }
  return role.data === "admin" ? <AdminHome /> : <MemberHome />
}

export default App
