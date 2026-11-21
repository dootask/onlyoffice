/**
 * 弹窗与消息统一走 @dootask/tools（DooTask 原生样式）：
 * - 确认框 dialog.confirm；轻提示 toast.success / toast.error
 * 脱离宿主（本地开发直开浏览器）时降级：确认用 window.confirm，消息走调用方兜底。
 */

let hostedCache: boolean | null = null

async function tools() {
  return import('@dootask/tools')
}

async function inHost(): Promise<boolean> {
  if (hostedCache !== null) return hostedCache
  try {
    hostedCache = await (await tools()).isHosted()
  } catch {
    hostedCache = false
  }
  return hostedCache
}

export async function confirmDialog(o: {
  title: string
  content?: string
  okText?: string
  cancelText?: string
}): Promise<boolean> {
  if (await inHost()) {
    try {
      return await (await tools()).dialog.confirm(o)
    } catch {
      /* 降级 */
    }
  }
  return window.confirm(o.content ? `${o.title}\n\n${o.content}` : o.title)
}

export async function notifySuccess(msg: string, fallback?: (m: string) => void) {
  if (await inHost()) {
    try {
      await (await tools()).toast.success(msg)
      return
    } catch {
      /* 降级 */
    }
  }
  fallback?.(msg)
}

export async function notifyError(msg: string, fallback?: (m: string) => void) {
  if (await inHost()) {
    try {
      await (await tools()).toast.error(msg)
      return
    } catch {
      /* 降级 */
    }
  }
  fallback?.(msg)
}
