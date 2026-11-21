import { onMounted, ref } from "vue"
import {
    isHosted,
    getAppToken,
    getTheme,
    onThemeChange,
    getLanguage,
    onLanguageChange,
    getUserInfo,
    getSafeArea,
    onSafeAreaChange,
    onBeforeClose,
} from "@dootask/tools"
import type { Language, SafeArea, Theme, UserInfo } from "@dootask/tools"

/**
 * @dootask/tools（2.x）适配层
 *
 * OKR 以 iframe 窗口运行在 DooTask 里，身份、主题、语言都从 SDK 取。
 * 直接用浏览器打开（独立调试）时 isHosted() 为 false，接口会因缺少应用令牌返回 401。
 */

let hostedPromise: Promise<boolean> | null = null

/** 是否运行在 DooTask 里（结果缓存，只握手一次） */
export const hosted = (): Promise<boolean> => {
    hostedPromise ??= isHosted().catch(() => false)
    return hostedPromise
}

/** 应用令牌，接口请求放在 Authorization: Bearer 里；不在 DooTask 里返回空字符串 */
export const appToken = async (): Promise<string> => {
    if (!(await hosted())) return ""
    try {
        return await getAppToken()
    } catch {
        return ""
    }
}

/** 移动端安全距离写进页面用的 CSS 变量（顶部状态栏、底部导航条） */
const applySafeArea = (area: SafeArea) => {
    const root = document.documentElement.style
    root.setProperty("--status-bar-height", `${area.top}px`)
    root.setProperty("--navigation-bar-height", `${area.bottom}px`)
}

export interface DooTaskInitData {
    theme: Theme
    language: Language
    userInfo: UserInfo
}

/**
 * 启动初始化：取主题、语言、当前用户和安全距离，并订阅它们的变化。
 * 不在 DooTask 里时返回 null。
 */
export const initDooTask = async (handlers: {
    onTheme: (theme: Theme) => void
    onLanguage: (language: Language) => void
}): Promise<DooTaskInitData | null> => {
    if (!(await hosted())) return null
    const [theme, language, userInfo, safeArea] = await Promise.all([getTheme(), getLanguage(), getUserInfo(), getSafeArea()])
    applySafeArea(safeArea)
    onSafeAreaChange(applySafeArea)
    onThemeChange(handlers.onTheme)
    onLanguageChange(handlers.onLanguage)
    return { theme, language, userInfo }
}

/**
 * 关闭窗口前先关掉页面里打开的弹窗、抽屉：shouldBlock 返回 true 时阻止这次关闭。
 * 返回取消函数。
 */
export const interceptClose = (shouldBlock: () => boolean): (() => void) => {
    let off: (() => void) | null = null
    let cancelled = false
    void hosted().then((ok) => {
        if (ok && !cancelled) off = onBeforeClose(() => !shouldBlock())
    })
    return () => {
        cancelled = true
        off?.()
    }
}

/** 响应式的「在 DooTask 里」标记，供模板 v-if 使用（初值 false，挂载后赋值） */
export function useHostedFlag() {
    const inDooTask = ref(false)
    onMounted(async () => {
        inDooTask.value = await hosted()
    })
    return inDooTask
}
