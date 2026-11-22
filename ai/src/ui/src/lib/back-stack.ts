import { useEffect, useRef } from "react"
import { onNativeBack } from "@dootask/tools"

import { hosted } from "./dootask"

type Layer = { close: () => void }

// 打开着的层（详情页、抽屉、弹窗），手机返回先收起最上面一层；都收起后恢复默认（收起应用）
const layers: Layer[] = []
let off: (() => void) | null = null

const sync = () => {
  if (!layers.length) {
    off?.()
    off = null
    return
  }
  void hosted().then((ok) => {
    if (ok && layers.length && !off) off = onNativeBack(() => layers[layers.length - 1]?.close())
  })
}

export const useBackLayer = (active: boolean, close: () => void) => {
  const closeRef = useRef(close)
  closeRef.current = close

  useEffect(() => {
    if (!active) return
    const layer = { close: () => closeRef.current() }
    layers.push(layer)
    sync()
    return () => {
      layers.splice(layers.indexOf(layer), 1)
      sync()
    }
  }, [active])
}
