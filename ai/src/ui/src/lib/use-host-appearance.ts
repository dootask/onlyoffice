import { useEffect, useState } from "react"
import {
  getCapsuleRect,
  getSafeArea,
  getTheme,
  onCapsuleChange,
  onSafeAreaChange,
  onThemeChange,
  type Theme,
} from "@dootask/tools"

import { hosted } from "./dootask"
import { applyCapsule, applySafeArea, watchDrawerCapsule } from "./host-layout"

const applyTheme = (theme: Theme) => {
  const root = document.documentElement
  root.classList.toggle("dark", theme === "dark")
  root.setAttribute("data-theme", theme)
}

/** 主题、安全距离、胶囊位置跟随 DooTask；返回是否可以显示内容了 */
export const useHostAppearance = () => {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    // 首屏主题取地址里的 theme（菜单地址带 {system_theme}），之后跟随 DooTask 切换
    applyTheme(new URLSearchParams(window.location.search).get("theme") === "dark" ? "dark" : "light")

    const offs: Array<() => void> = []
    let cancelled = false
    const subscribe = async () => {
      if (!(await hosted())) return
      const [theme, area, capsule] = await Promise.all([getTheme(), getSafeArea(), getCapsuleRect()])
      if (cancelled) return
      applyTheme(theme)
      applySafeArea(area)
      applyCapsule(capsule)
      offs.push(onThemeChange(applyTheme), onSafeAreaChange(applySafeArea), onCapsuleChange(applyCapsule), watchDrawerCapsule())
    }
    subscribe()
      .catch((error) => console.error("Failed to connect DooTask", error))
      .finally(() => {
        if (!cancelled) setReady(true)
      })
    return () => {
      cancelled = true
      offs.forEach((off) => off())
    }
  }, [])

  return ready
}
