/**
 * 控件外观，对齐 DooTask 主程序的表单样式（同应用商店 internal/styles/controls.ts）：
 * 靠填充色块分层、不用边框；触屏（pointer-coarse）尺寸加大。圆角刻度：md = 8、lg = 10
 */

/** 输入框、选择框共用：灰色填充无边框，悬停浅主色描边，聚焦主色描边并转为表面色底 */
export const fieldBaseClass = [
  'rounded-md border border-transparent bg-fill text-sm text-foreground shadow-none outline-none',
  'transition-[border-color,background-color] duration-200 placeholder:text-text-4',
  'hover:border-input-border-hover focus-visible:border-input-border-focus focus-visible:bg-surface',
  'disabled:cursor-not-allowed disabled:border-transparent disabled:bg-fill-hover disabled:text-text-3',
  'pointer-coarse:rounded-lg pointer-coarse:text-base',
].join(' ')

/** 单行控件的高度和左右内边距：高 32，触屏高 40 */
export const fieldSizeClass = 'h-8 px-2.5 pointer-coarse:h-10 pointer-coarse:px-3'
