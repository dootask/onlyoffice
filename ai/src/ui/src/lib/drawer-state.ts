import { createContext, useState } from "react"

/** 抽屉要打开的内容和开关分开存：关上时内容留到滑出动画播完再清掉（内容包一层，null 也能当内容） */
export const useDrawer = <T>() => {
  const [content, setContent] = useState<{ value: T } | null>(null)
  const [open, setOpen] = useState(false)
  return {
    content,
    open,
    show: (value: T) => {
      setContent({ value })
      setOpen(true)
    },
    close: () => setOpen(false),
    clear: () => setContent(null),
  }
}

export type DrawerState<T> = ReturnType<typeof useDrawer<T>>

/** DrawerHost 传给里面 Drawer 的开关和动画播完的回调 */
export const DrawerPresence = createContext({ open: true, onClosed: () => {} })
