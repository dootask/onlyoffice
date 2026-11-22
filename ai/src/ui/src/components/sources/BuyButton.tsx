import { Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { Dooai } from "@/hooks/use-dooai"
import { useI18n } from "@/lib/i18n-context"

export const BuyButton = ({ dooai, secondary }: { dooai: Dooai; secondary?: boolean }) => {
  const { t } = useI18n()
  return (
    <Button
      type="button"
      size="sm"
      variant={secondary ? "secondary" : "default"}
      disabled={dooai.buying}
      onClick={() => void dooai.buy()}
    >
      {dooai.buying && <Loader2 className="animate-spin" />}
      {t("sources.buy")}
    </Button>
  )
}
