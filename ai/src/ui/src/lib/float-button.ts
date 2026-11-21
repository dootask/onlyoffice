// ui/src/lib/float-button.ts
import { getHostPreference, setHostPreference } from "@dootask/tools"

// 悬浮按钮的显示偏好由 DooTask 按账号保存在本机，经宿主偏好 ai.float_button 读写，
// 保存后 DooTask 立即显示或隐藏悬浮按钮。

/** 读取当前账号的悬浮按钮显示偏好（默认显示） */
export const loadFloatButtonVisible = async (): Promise<boolean> => {
  try {
    return (await getHostPreference<boolean>("ai.float_button")) !== false
  } catch (error) {
    console.error("Failed to load float button preference", error)
    return true
  }
}

/** 保存悬浮按钮显示偏好 */
export const saveFloatButtonVisible = (visible: boolean): Promise<void> =>
  setHostPreference("ai.float_button", visible)
