import { createContext, useContext } from "react"

import { FALLBACK_LANGUAGE, translateInternal, type Language, type Translate } from "./i18n-core"

export const I18nContext = createContext<{ lang: Language; t: Translate }>({
  lang: FALLBACK_LANGUAGE,
  t: (key, params) => translateInternal(FALLBACK_LANGUAGE, key, params),
})

export const useI18n = () => useContext(I18nContext)
