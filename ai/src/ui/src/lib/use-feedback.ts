import { useMemo } from "react"
import { dialog } from "@dootask/tools"

import { errorText } from "./errors"
import { useI18n } from "./i18n-context"

export const useFeedback = () => {
  const { t } = useI18n()
  return useMemo(
    () => ({
      showError: (error: unknown, fallback: string) =>
        void dialog.error({ title: t("common.error"), content: errorText(error, fallback) }),
      confirmDiscard: () =>
        dialog.confirm({
          title: t("common.discardTitle"),
          okText: t("common.discard"),
          cancelText: t("common.cancel"),
        }),
    }),
    [t],
  )
}
