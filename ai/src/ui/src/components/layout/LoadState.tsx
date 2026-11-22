import { Loader2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { useI18n } from "@/lib/i18n-context"

/** 数据还没有读到时的占位：读取中，或者失败了可以重试 */
export const LoadState = ({ error, onRetry }: { error: string; onRetry: () => void }) => {
  const { t } = useI18n()
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-3 text-sm text-text-2" role="status">
      {error ? (
        <>
          <p>{error}</p>
          <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
            {t("common.retry")}
          </Button>
        </>
      ) : (
        <Loader2 className="h-5 w-5 animate-spin" />
      )}
    </div>
  )
}
