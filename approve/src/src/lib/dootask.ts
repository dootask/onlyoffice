import { useEffect, useState } from 'react'
import { getLocale } from '#/lib/api'
import { translate } from '#/lib/i18n/translate'

// 前端侧 @dootask/tools（2.x）封装。SDK 依赖 window，一律动态 import，避免 SSR 阶段触碰。

export interface DooTaskUser {
  userid: number
  nickname?: string
  email?: string
  userimg?: string
  [key: string]: unknown
}

export type DooTaskStatus = 'loading' | 'ready' | 'standalone' | 'error'

export interface DooTaskState {
  status: DooTaskStatus
  user: DooTaskUser | null
}

function loadTools() {
  return import('@dootask/tools')
}

function applyTheme(theme: string) {
  const dark = theme === 'dark'
  const root = document.documentElement
  root.classList.toggle('dark', dark)
  root.classList.toggle('light', !dark)
  root.style.colorScheme = dark ? 'dark' : 'light'
}

// 握手只做一次，多个组件共用结果。
let connecting: Promise<DooTaskState> | null = null

function connect(): Promise<DooTaskState> {
  connecting ??= (async (): Promise<DooTaskState> => {
    const tools = await loadTools()
    if (!(await tools.isHosted())) return { status: 'standalone', user: null }
    try {
      applyTheme(await tools.getTheme())
      tools.onThemeChange(applyTheme)
      const user = (await tools.getUserInfo()) as unknown as DooTaskUser
      return { status: 'ready', user }
    } catch {
      return { status: 'error', user: null }
    }
  })().catch((): DooTaskState => ({ status: 'standalone', user: null }))
  return connecting
}

/**
 * 与 DooTask 握手，取当前用户并让页面主题跟随 DooTask。
 * - 在 DooTask 里：status=ready；
 * - 直接用浏览器打开：status=standalone（接口会因缺少应用令牌返回 401，页面按状态降级展示）。
 */
export function useDooTask(): DooTaskState {
  const [state, setState] = useState<DooTaskState>({
    status: 'loading',
    user: null,
  })

  useEffect(() => {
    let cancelled = false
    void connect().then((next) => {
      if (!cancelled) setState(next)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return state
}

/** 重要操作确认：在 DooTask 里用它的确认框，否则用 window.confirm。返回是否确认。 */
export async function confirmAction(
  content: string,
  title?: string,
): Promise<boolean> {
  title = title ?? translate(getLocale(), 'common.confirmTitle')
  try {
    const tools = await loadTools()
    if (await tools.isHosted())
      return await tools.dialog.confirm({ title, content })
  } catch {
    /* 取不到 SDK 时落到下方回退 */
  }
  return typeof window === 'undefined'
    ? true
    : window.confirm(`${title}\n${content}`)
}

/** 预览图片（多图可左右切换）：在 DooTask 里用它的预览，否则新窗口打开当前图。 */
export async function previewImage(
  urls: Array<string>,
  index = 0,
): Promise<void> {
  if (urls.length === 0 || typeof window === 'undefined') return
  const absolute = urls.map((u) => new URL(u, window.location.href).href)
  try {
    const tools = await loadTools()
    if (await tools.isHosted()) {
      await tools.previewImage(absolute, index)
      return
    }
  } catch {
    /* 取不到 SDK 时落到下方回退 */
  }
  window.open(absolute[index] ?? absolute[0], '_blank')
}

/** 轻量警告提示（如表单校验不通过）：在 DooTask 里用它的提示，否则 alert。 */
export async function warnMessage(message: string): Promise<void> {
  try {
    const tools = await loadTools()
    if (await tools.isHosted()) {
      await tools.toast.warning(message)
      return
    }
  } catch {
    /* 取不到 SDK 时落到下方回退 */
  }
  if (typeof window !== 'undefined') window.alert(message)
}

/** 打开 DooTask 的用户卡片（资料、发消息等）；不在 DooTask 里或旧版不支持时不做事。 */
export async function openUserCard(userid: number): Promise<void> {
  try {
    const tools = await loadTools()
    if ((await tools.isHosted()) && (await tools.isSupported('openUserCard')))
      await tools.openUserCard(userid)
  } catch {
    /* 打不开就算了 */
  }
}
