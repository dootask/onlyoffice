/**
 * 应用内「可关闭浮层」的原生返回（配合 @dootask/tools 的 onNativeBack）。
 *
 * 移动端原生返回（返回键、侧滑）默认收起应用；页面里开着浮层时登记 onNativeBack，返回改为关最上面的浮层：
 *   - 浮层组件用 useBackLayer 把自己的关闭函数压栈，栈顶优先；
 *   - 栈空时页面上还开着 Radix / vaul 弹层（下拉、日期选择、弹窗、抽屉）的，模拟 Esc 关掉最上面那个；
 *   - 浮层全关后注销，恢复默认。
 *
 * app-shell 握手就绪后用 connectBackLayers 接到 SDK。
 */
import { useEffect, useRef } from 'react'

type CloseFn = () => void

const stack: Array<CloseFn> = []
/** 栈变化时重新判断要不要登记 */
let syncRegistration: (() => void) | null = null

/** 注册一个浮层的关闭函数（压栈），返回注销函数（出栈）。 */
export function pushBackLayer(close: CloseFn): () => void {
  stack.push(close)
  syncRegistration?.()
  return () => {
    const i = stack.lastIndexOf(close)
    if (i >= 0) stack.splice(i, 1)
    syncRegistration?.()
  }
}

/** 打开着的 Radix 弹层：弹窗、抽屉、下拉选择、菜单、气泡（Popover、日期选择） */
const OPEN_LAYER = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[role="listbox"][data-state="open"]',
  '[role="menu"][data-state="open"]',
  '[data-radix-popper-content-wrapper]',
].join(',')

function hasLayer(): boolean {
  return stack.length > 0 || document.querySelector(OPEN_LAYER) !== null
}

/** 处理一次返回：关栈顶浮层；栈空时发一次 Esc（Radix 的 DismissableLayer 只关最上层） */
function closeTopLayer(): void {
  if (stack.length > 0) {
    stack[stack.length - 1]()
    return
  }
  const target = document.activeElement ?? document.body
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
}

/** 有浮层时登记 onNativeBack，全关后注销；返回取消函数 */
export function connectBackLayers(onNativeBack: (cb: () => void) => () => void): () => void {
  let off: (() => void) | null = null
  const sync = () => {
    const open = hasLayer()
    if (open && !off) {
      off = onNativeBack(closeTopLayer)
    } else if (!open && off) {
      off()
      off = null
    }
  }
  const observer = new MutationObserver(sync)
  observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-state'] })
  syncRegistration = sync
  sync()
  return () => {
    observer.disconnect()
    if (syncRegistration === sync) syncRegistration = null
    off?.()
  }
}

/**
 * React hook：active 为真时把 close 注册进返回栈，active 变假或组件卸载时注销。
 * close 经 ref 取最新，避免闭包过期；仅 active 变化才重订阅。
 *
 * 用法（浮层组件内）：useBackLayer(open, () => setOpen(false))
 */
export function useBackLayer(active: boolean, close: CloseFn): void {
  const ref = useRef(close)
  ref.current = close
  useEffect(() => {
    if (!active) return
    return pushBackLayer(() => ref.current())
  }, [active])
}
