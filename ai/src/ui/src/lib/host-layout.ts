import { isSupported, setCapsulePosition, type Rect, type SafeArea } from "@dootask/tools"

// 内容和胶囊之间留的距离
const GAP = 12
/** 宽屏抽屉标题行离上、离右的距离：胶囊移到这里，和抽屉标题同一条中线、右边和抽屉内容对齐 */
const DRAWER_TOP = 20
const DRAWER_RIGHT = 24
/** 宽屏抽屉是侧边面板（和样式里的 md 断点一致）；窄屏抽屉占满屏幕，胶囊留在默认位置 */
const wideQuery = window.matchMedia("(min-width: 768px)")
const CAPSULE_VARS = ["--capsule-top", "--capsule-height", "--capsule-right", "--capsule-inset", "--drawer-capsule-top", "--drawer-capsule-inset"]

let supported = false
let safeTop = 0
let safeBottom = 0
/** 胶囊下边离页面顶部的距离，没有胶囊时为 0 */
let capsuleBottom = 0
let capsuleWidth = 0
/** 打开着的抽屉数 */
let drawers = 0
/** 胶囊正待在抽屉标题行的位置；DooTask 换打开方式、转屏时会自己作废，这时收到的别的位置就是默认位置 */
let moved: { top: number; right: number } | null = null

/** 弹窗、下拉从这以下开始，不被刘海和胶囊挡住：胶囊下边和顶部安全区取大的，写成 --overlay-top */
const overlayTop = () => Math.max(safeTop, capsuleBottom)

/** Radix 下拉、弹出层的碰撞边距（只能给数值，读不了 CSS 变量）：上面让开刘海和胶囊，下面让开 Home 条 */
export const overlayCollisionPadding = () => ({
  top: Math.max(12, overlayTop()),
  bottom: Math.max(12, safeBottom),
  left: 12,
  right: 12,
})

/** 宽屏开着抽屉时胶囊移到抽屉标题行，否则回默认位置；DooTask 不支持移胶囊时抽屉和页面一样用默认位置 */
const syncDrawerCapsule = () => {
  if (!supported || !capsuleWidth) return
  const top = safeTop + DRAWER_TOP
  const style = document.documentElement.style
  style.setProperty("--drawer-capsule-top", `${top}px`)
  style.setProperty("--drawer-capsule-inset", `${DRAWER_RIGHT + capsuleWidth + GAP}px`)
  const want = drawers > 0 && wideQuery.matches ? { top, right: DRAWER_RIGHT } : null
  if (want?.top === moved?.top && want?.right === moved?.right) return
  moved = want
  setCapsulePosition(want)
    .then((actual) => {
      if (!want || moved !== want || !actual?.width) return
      // 以宿主夹紧后的实际胶囊位置校准，确保抽屉标题始终和胶囊共中线
      moved = { top: actual.top, right: actual.right }
      style.setProperty("--drawer-capsule-top", `${actual.top}px`)
      style.setProperty("--drawer-capsule-inset", `${actual.right + actual.width + GAP}px`)
    })
    .catch(() => {})
}

/** 页面顶栏的变量只跟默认位置，抽屉移走胶囊时不变，抽屉后面的页面不会跳 */
export const applyCapsule = (rect: Rect) => {
  if (moved && rect.top === moved.top && rect.right === moved.right) return
  moved = null
  capsuleWidth = rect.width
  capsuleBottom = rect.width ? rect.top + rect.height : 0
  const style = document.documentElement.style
  style.setProperty("--overlay-top", `${overlayTop()}px`)
  // 没有胶囊时不写，走样式里的默认值
  if (!rect.width) {
    CAPSULE_VARS.forEach((name) => style.removeProperty(name))
    return
  }
  style.setProperty("--capsule-top", `${rect.top}px`)
  style.setProperty("--capsule-height", `${rect.height}px`)
  style.setProperty("--capsule-right", `${rect.right}px`)
  style.setProperty("--capsule-inset", `${rect.right + rect.width + GAP}px`)
  syncDrawerCapsule()
}

export const applySafeArea = (area: SafeArea) => {
  safeTop = area.top
  safeBottom = area.bottom
  const style = document.documentElement.style
  style.setProperty("--safe-area-top", `${area.top}px`)
  style.setProperty("--safe-area-bottom", `${area.bottom}px`)
  style.setProperty("--overlay-top", `${overlayTop()}px`)
  syncDrawerCapsule()
}

/** 连上 DooTask 后调用：查能不能移胶囊，宽窄屏切换时跟着移 */
export const watchDrawerCapsule = () => {
  void isSupported("setCapsulePosition").then((value) => {
    supported = value
    syncDrawerCapsule()
  })
  wideQuery.addEventListener("change", syncDrawerCapsule)
  return () => wideQuery.removeEventListener("change", syncDrawerCapsule)
}

/** 抽屉打开时调用，返回关闭时调用的函数：宽屏把胶囊移到抽屉标题行，最后一个抽屉关掉时移回来 */
export const holdDrawerCapsule = () => {
  drawers++
  syncDrawerCapsule()
  let released = false
  return () => {
    if (released) return
    released = true
    drawers--
    syncDrawerCapsule()
  }
}
