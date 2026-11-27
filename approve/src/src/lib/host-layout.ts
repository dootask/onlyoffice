/**
 * 胶囊、安全区跟随 DooTask：写成根元素上的 CSS 变量，样式里按变量对齐（没有胶囊时不写，走 styles.css 的默认值）。
 * - --capsule-top / --capsule-height：顶栏、抽屉标题行和胶囊同一条中线
 * - --capsule-inset：右侧让出胶囊再留 12
 * - --safe-area-top / --safe-area-bottom：上下安全区
 * - --overlay-top：弹窗、下拉从这以下开始，不被刘海和胶囊挡住（胶囊下边和顶部安全区取大的）
 * - 宽屏开着抽屉时把胶囊移到抽屉标题行（--drawer-capsule-*），关掉最后一个抽屉移回来
 * SDK 依赖 window，由调用方动态 import 后传进来。
 */
import type * as DooTools from '@dootask/tools'

type Tools = typeof DooTools
type Rect = Awaited<ReturnType<Tools['getCapsuleRect']>>
type SafeArea = Awaited<ReturnType<Tools['getSafeArea']>>

/** 内容和胶囊之间留的距离 */
const GAP = 12
/** 宽屏抽屉标题行离上、离右的距离：胶囊移到这里，和抽屉标题同一条中线、右边和抽屉内容对齐 */
const DRAWER_TOP = 20
const DRAWER_RIGHT = 24
const CAPSULE_VARS = [
  '--capsule-top',
  '--capsule-height',
  '--capsule-right',
  '--capsule-inset',
  '--drawer-capsule-top',
  '--drawer-capsule-inset',
]

let tools: Tools | null = null
let wideQuery: MediaQueryList | null = null
let supported = false
let safeTop = 0
let safeBottom = 0
/** 胶囊下边离页面顶部的距离，没有胶囊时为 0 */
let capsuleBottom = 0
let capsuleWidth = 0
/** 打开着的抽屉数 */
let drawers = 0
/** 胶囊正待在移过去的位置；DooTask 换打开方式、转屏时会自己作废，这时收到的别的位置就是默认位置 */
let moved: { top: number; right: number } | null = null

const rootStyle = () => document.documentElement.style

const overlayTop = () => Math.max(safeTop, capsuleBottom)

/** Radix 下拉、弹出层的碰撞边距（只能给数值，读不了 CSS 变量）：上面让开刘海和胶囊，下面让开 Home 条 */
export function overlayCollisionPadding() {
  return { top: overlayTop(), bottom: safeBottom, left: 8, right: 8 }
}

/** 宽屏开着抽屉时胶囊移到抽屉标题行，否则回默认位置；DooTask 不支持移胶囊时抽屉和别的页面一样用默认位置 */
function syncCapsule() {
  if (!tools || !supported || !capsuleWidth) return
  const style = rootStyle()
  const drawerTop = safeTop + DRAWER_TOP
  style.setProperty('--drawer-capsule-top', `${drawerTop}px`)
  style.setProperty(
    '--drawer-capsule-inset',
    `${DRAWER_RIGHT + capsuleWidth + GAP}px`,
  )
  const want =
    drawers > 0 && wideQuery?.matches
      ? { top: drawerTop, right: DRAWER_RIGHT }
      : null
  if (want?.top === moved?.top && want?.right === moved?.right) return
  moved = want
  tools.setCapsulePosition(want).catch(() => {})
}

/** 页面顶栏的变量只跟默认位置，抽屉移走胶囊时不变，抽屉后面的页面不会跳 */
function applyCapsule(rect: Rect) {
  if (moved && rect.top === moved.top && rect.right === moved.right) return
  moved = null
  capsuleWidth = rect.width
  capsuleBottom = rect.width ? rect.top + rect.height : 0
  const style = rootStyle()
  style.setProperty('--overlay-top', `${overlayTop()}px`)
  if (!rect.width) {
    CAPSULE_VARS.forEach((name) => style.removeProperty(name))
    return
  }
  style.setProperty('--capsule-top', `${rect.top}px`)
  style.setProperty('--capsule-height', `${rect.height}px`)
  style.setProperty('--capsule-right', `${rect.right}px`)
  style.setProperty('--capsule-inset', `${rect.right + rect.width + GAP}px`)
  syncCapsule()
}

function applySafeArea(area: SafeArea) {
  safeTop = area.top
  safeBottom = area.bottom
  rootStyle().setProperty('--safe-area-top', `${area.top}px`)
  rootStyle().setProperty('--safe-area-bottom', `${area.bottom}px`)
  rootStyle().setProperty('--overlay-top', `${overlayTop()}px`)
  syncCapsule()
}

/** 连上 DooTask 后调用：取一次胶囊、安全区并跟随变化；返回取消函数 */
export async function connectHostLayout(sdk: Tools): Promise<() => void> {
  tools = sdk
  wideQuery = window.matchMedia('(min-width: 768px)')
  const offs = [
    sdk.onSafeAreaChange(applySafeArea),
    sdk.onCapsuleChange(applyCapsule),
  ]
  wideQuery.addEventListener('change', syncCapsule)
  const [area, rect, canMove] = await Promise.all([
    sdk.getSafeArea(),
    sdk.getCapsuleRect(),
    sdk.isSupported('setCapsulePosition'),
  ])
  supported = canMove
  applySafeArea(area)
  applyCapsule(rect)
  return () => {
    offs.forEach((off) => off())
    wideQuery?.removeEventListener('change', syncCapsule)
  }
}

/** 抽屉打开时调用，返回关闭时调用的函数：宽屏把胶囊移到抽屉标题行，最后一个抽屉关掉时移回来 */
export function holdDrawerCapsule(): () => void {
  drawers++
  syncCapsule()
  let released = false
  return () => {
    if (released) return
    released = true
    drawers--
    syncCapsule()
  }
}
