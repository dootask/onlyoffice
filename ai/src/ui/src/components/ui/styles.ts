// 输入框、多行输入、下拉触发器和组合输入共用的外观
export const fieldClass =
  "rounded-md border border-transparent bg-fill text-sm text-foreground outline-none transition-[border-color,background-color] duration-200 placeholder:text-text-4 hover:border-field-hover aria-[invalid=true]:border-danger pointer-coarse:rounded-lg pointer-coarse:text-base"

export const fieldFocusClass = "focus-visible:border-field-focus focus-visible:bg-surface"

export const fieldDisabledClass =
  "disabled:cursor-not-allowed disabled:bg-fill-hover disabled:text-text-3 disabled:hover:border-transparent"
