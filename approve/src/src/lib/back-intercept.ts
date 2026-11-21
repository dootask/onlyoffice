/**
 * 应用内「可关闭浮层」的返回拦截栈（配合 @dootask/tools 的 onBeforeClose）。
 *
 * DooTask 关闭窗口前（移动端返回键、胶囊关闭）会回调 onBeforeClose。
 * 这里维护一个 LIFO 栈：每个打开的浮层（抽屉/弹窗）注册自己的关闭函数；
 *   - 回调时栈非空 → 关闭最近打开的浮层并拦截（不关窗口）；
 *   - 栈为空 → 放行，DooTask 正常关闭窗口。
 *
 * 注册由 app-shell 统一接到 onBeforeClose；浮层组件用 useBackLayer 接入。
 * 栈空时页面上还开着 Radix / vaul 弹层（下拉、日期选择、弹窗、抽屉）的，模拟 Esc 关掉最上面那个。
 */
import { useEffect, useRef } from 'react'

type CloseFn = () => void

const stack: Array<CloseFn> = []

/** 注册一个浮层的关闭函数（压栈），返回注销函数（出栈）。 */
export function pushBackLayer(close: CloseFn): () => void {
  stack.push(close)
  return () => {
    const i = stack.lastIndexOf(close)
    if (i >= 0) stack.splice(i, 1)
  }
}

/**
 * 处理一次返回：栈非空 → 关闭栈顶浮层并返回 true（拦截）；否则返回 false（放行）。
 * app-shell 在 onBeforeClose 里取反使用（回调返回 false 才阻止关闭）。
 */
export function handleBackIntercept(): boolean {
  if (stack.length > 0) {
    stack[stack.length - 1]()
    return true
  }
  return closeOpenLayer()
}

/** 打开着的 Radix 弹层：弹窗、抽屉、下拉选择、菜单、气泡（Popover、日期选择） */
const OPEN_LAYER = [
  '[role="dialog"][data-state="open"]',
  '[role="alertdialog"][data-state="open"]',
  '[role="listbox"][data-state="open"]',
  '[role="menu"][data-state="open"]',
  '[data-radix-popper-content-wrapper]',
].join(',')

/** 有打开的弹层就发一次 Esc（Radix 的 DismissableLayer 只关最上层），返回是否关了 */
function closeOpenLayer(): boolean {
  if (!document.querySelector(OPEN_LAYER)) return false
  const target = document.activeElement ?? document.body
  target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }))
  return true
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
