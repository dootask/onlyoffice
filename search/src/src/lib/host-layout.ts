/**
 * 胶囊、安全区跟随 DooTask：写成根元素上的 CSS 变量，样式里按变量对齐（没有胶囊时不写，走 styles.css 的默认值）。
 * - --capsule-top / --capsule-height：标题行和胶囊同一条中线
 * - --capsule-right：窄屏内容左右边距
 * - --capsule-inset：右侧让出胶囊再留 12
 * - --safe-area-top / --safe-area-bottom：上下安全区
 * - --overlay-top：下拉从这以下开始，不被刘海和胶囊挡住（胶囊下边和顶部安全区取大的）
 * SDK 依赖 window，由调用方动态 import 后传进来。
 */
import type * as DooTools from '@dootask/tools'

type Tools = typeof DooTools
type Rect = Awaited<ReturnType<Tools['getCapsuleRect']>>
type SafeArea = Awaited<ReturnType<Tools['getSafeArea']>>

/** 内容和胶囊之间留的距离 */
const GAP = 12
const CAPSULE_VARS = ['--capsule-top', '--capsule-height', '--capsule-right', '--capsule-inset']

let safeTop = 0
let safeBottom = 0
/** 胶囊下边离页面顶部的距离，没有胶囊时为 0 */
let capsuleBottom = 0

const rootStyle = () => document.documentElement.style

const overlayTop = () => Math.max(safeTop, capsuleBottom)

/** Radix 下拉的碰撞边距（只能给数值，读不了 CSS 变量）：上面让开刘海和胶囊，下面让开 Home 条 */
export function overlayCollisionPadding() {
  return { top: overlayTop(), bottom: safeBottom, left: 8, right: 8 }
}

function applyCapsule(rect: Rect) {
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
}

function applySafeArea(area: SafeArea) {
  safeTop = area.top
  safeBottom = area.bottom
  const style = rootStyle()
  style.setProperty('--safe-area-top', `${area.top}px`)
  style.setProperty('--safe-area-bottom', `${area.bottom}px`)
  style.setProperty('--overlay-top', `${overlayTop()}px`)
}

/** 连上 DooTask 后调用：取一次胶囊、安全区并跟随变化 */
export async function connectHostLayout(sdk: Tools): Promise<void> {
  sdk.onSafeAreaChange(applySafeArea)
  sdk.onCapsuleChange(applyCapsule)
  const [area, rect] = await Promise.all([sdk.getSafeArea(), sdk.getCapsuleRect()])
  applySafeArea(area)
  applyCapsule(rect)
}
