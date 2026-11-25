import { HomeContent } from "@/components/home/HomeContent"
import { Page } from "@/components/layout/Page"
import { useI18n } from "@/lib/i18n-context"

export const MemberHome = () => {
  const { t } = useI18n()
  return (
    <Page title={t("app.title")}>
      <HomeContent />
    </Page>
  )
}
