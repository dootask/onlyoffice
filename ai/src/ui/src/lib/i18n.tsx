import { useEffect, useMemo, useState, type ReactNode } from "react"
import { onLanguageChange } from "@dootask/tools"

import { hosted } from "./dootask"
import { detectLanguage, toLanguage, translateInternal, type Translate } from "./i18n-core"
import { I18nContext } from "./i18n-context"

export const I18nProvider = ({ children }: { children: ReactNode }) => {
  const [lang, setLang] = useState(detectLanguage)

  useEffect(() => {
    let off: (() => void) | null = null
    let cancelled = false
    void hosted().then((ok) => {
      if (ok && !cancelled) off = onLanguageChange((language) => setLang(toLanguage(language)))
    })
    return () => {
      cancelled = true
      off?.()
    }
  }, [])

  const value = useMemo(
    () => ({
      lang,
      t: ((key, params) => translateInternal(lang, key, params)) satisfies Translate,
    }),
    [lang],
  )
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}
