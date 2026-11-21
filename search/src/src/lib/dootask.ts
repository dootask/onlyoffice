/**
 * 与 DooTask 握手（浏览器侧，动态 import 避免 SSR 触碰 window）。
 * 主题、移动端安全距离跟随 DooTask；脱离宿主时降级（standalone）。
 */
import { useEffect, useState } from 'react'

export type BridgeStatus = 'loading' | 'ready' | 'standalone'

let sharedStatus: BridgeStatus = 'loading'
const subscribers = new Set<(s: BridgeStatus) => void>()
let handshake: Promise<void> | null = null

function emit(next: BridgeStatus) {
  sharedStatus = next
  for (const fn of subscribers) fn(next)
}

function applyTheme(theme: string) {
  const dark = theme === 'dark'
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.classList.toggle('light', !dark)
  // 同步 color-scheme，否则首屏内联脚本写的旧值会残留
  root.style.colorScheme = dark ? 'dark' : 'light'
}

function applySafeArea(area: { top: number; bottom: number }) {
  const root = document.documentElement
  root.style.setProperty('--safe-top', `${area.top}px`)
  root.style.setProperty('--safe-bottom', `${area.bottom}px`)
}

async function runHandshake(): Promise<void> {
  try {
    const tools = await import('@dootask/tools')
    if (!(await tools.isHosted())) {
      emit('standalone')
      return
    }
    // URL ?theme= 只是首屏兜底，这里以 DooTask 实际主题为准
    applyTheme(await tools.getTheme())
    tools.onThemeChange(applyTheme)
    // 移动端安全距离：顶部/底部让位（桌面为 0）
    applySafeArea(await tools.getSafeArea())
    tools.onSafeAreaChange(applySafeArea)
    emit('ready')
  } catch {
    emit('standalone')
  }
}

export function useDooTask(): BridgeStatus {
  const [status, setStatus] = useState<BridgeStatus>(sharedStatus)
  useEffect(() => {
    subscribers.add(setStatus)
    setStatus(sharedStatus)
    if (!handshake) handshake = runHandshake()
    return () => {
      subscribers.delete(setStatus)
    }
  }, [])
  return status
}
