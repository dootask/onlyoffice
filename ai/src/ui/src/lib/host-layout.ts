import type { Rect, SafeArea } from "@dootask/tools"

// 内容和胶囊之间留的距离
const GAP = 12
const CAPSULE_VARS = ["--capsule-top", "--capsule-height", "--capsule-right", "--capsule-inset"]

export const applyCapsule = (rect: Rect) => {
  const style = document.documentElement.style
  // 没有胶囊时不写，走样式里的默认值
  if (!rect.width) {
    CAPSULE_VARS.forEach((name) => style.removeProperty(name))
    return
  }
  style.setProperty("--capsule-top", `${rect.top}px`)
  style.setProperty("--capsule-height", `${rect.height}px`)
  style.setProperty("--capsule-right", `${rect.right}px`)
  style.setProperty("--capsule-inset", `${rect.right + rect.width + GAP}px`)
}

export const applySafeArea = (area: SafeArea) => {
  const style = document.documentElement.style
  style.setProperty("--safe-area-top", `${area.top}px`)
  style.setProperty("--safe-area-bottom", `${area.bottom}px`)
}
