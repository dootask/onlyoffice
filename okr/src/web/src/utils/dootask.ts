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
    getCapsuleRect,
    onCapsuleChange,
    onNativeBack,
} from "@dootask/tools"
import type { Language, Rect, SafeArea, Theme, UserInfo } from "@dootask/tools"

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

/**
 * 胶囊的位置写进 CSS 变量（--capsule-top 含安全距离），顶栏据此让开胶囊、和胶囊上下居中；
 * 没有胶囊（非沉浸式、独立打开）时去掉变量，样式里按默认值排
 */
const applyCapsule = (rect: Rect) => {
    const root = document.documentElement.style
    for (const name of ["top", "right", "width", "height"] as const) {
        if (rect.width > 0) {
            root.setProperty(`--capsule-${name}`, `${rect[name]}px`)
        } else {
            root.removeProperty(`--capsule-${name}`)
        }
    }
}

export interface DooTaskInitData {
    theme: Theme
    language: Language
    userInfo: UserInfo
}

/**
 * 启动初始化：取主题、语言、当前用户、安全距离和胶囊位置，并订阅它们的变化。
 * 不在 DooTask 里时返回 null。
 */
export const initDooTask = async (handlers: {
    onTheme: (theme: Theme) => void
    onLanguage: (language: Language) => void
}): Promise<DooTaskInitData | null> => {
    if (!(await hosted())) return null
    const [theme, language, userInfo, safeArea, capsule] = await Promise.all([getTheme(), getLanguage(), getUserInfo(), getSafeArea(), getCapsuleRect()])
    applySafeArea(safeArea)
    applyCapsule(capsule)
    onSafeAreaChange(applySafeArea)
    onCapsuleChange(applyCapsule)
    onThemeChange(handlers.onTheme)
    onLanguageChange(handlers.onLanguage)
    return { theme, language, userInfo }
}

/**
 * 页面里有弹窗、抽屉时登记原生返回（移动端返回键 / 侧滑）：返回先关最上面的一层，全关后恢复默认（收起应用）
 * hasLayer 判断有没有打开的层，closeTop 关掉最上面的一层。返回取消函数
 */
export const backClosesLayers = (hasLayer: () => boolean, closeTop: () => void): (() => void) => {
    let off: (() => void) | null = null
    let stopped = false
    const sync = () => {
        const open = hasLayer()
        if (open && !off) {
            off = onNativeBack(closeTop)
        } else if (!open && off) {
            off()
            off = null
        }
    }
    const observer = new MutationObserver(sync)
    void hosted().then((ok) => {
        if (!ok || stopped) return
        observer.observe(document.body, { childList: true, subtree: true })
        sync()
    })
    return () => {
        stopped = true
        observer.disconnect()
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
