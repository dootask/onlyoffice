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
    setCapsulePosition,
    isSupported,
    onNativeBack,
    toast as dooToast,
    dialog as dooDialog,
} from "@dootask/tools"
import type { DialogOptions, Language, Rect, SafeArea, Theme, UserInfo } from "@dootask/tools"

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

/** 宽屏抽屉标题行离上、离右的距离：抽屉打开时胶囊移到这里，和抽屉标题同一条中线、右边和抽屉内容对齐 */
const DRAWER_TOP = 20
const DRAWER_RIGHT = 24
/** 内容和胶囊之间留的距离 */
const CAPSULE_GAP = 12
/** 抽屉是侧边面板的屏宽，和 OkrDrawer 的断点一致；窄屏抽屉占满屏幕，胶囊留在默认位置 */
const wideQuery = window.matchMedia("(min-width: 768px)")

let canMove = false
let safeTop = 0
let capsuleWidth = 0
/** 打开着的抽屉数 */
let drawers = 0
/** 胶囊正待在抽屉标题行；DooTask 换打开方式、转屏时会自己作废，这时收到的别的位置就是默认位置 */
let moved: { top: number; right: number } | null = null

/** 宽屏开着抽屉时胶囊移到抽屉标题行，否则回默认位置；DooTask 不支持移胶囊时抽屉和页面一样用默认位置 */
const syncDrawerCapsule = () => {
    if (!canMove || !capsuleWidth) return
    const root = document.documentElement.style
    const top = safeTop + DRAWER_TOP
    root.setProperty("--drawer-capsule-top", `${top}px`)
    root.setProperty("--drawer-capsule-inset", `${DRAWER_RIGHT + capsuleWidth + CAPSULE_GAP}px`)
    const want = drawers > 0 && wideQuery.matches ? { top, right: DRAWER_RIGHT } : null
    if (want?.top === moved?.top && want?.right === moved?.right) return
    moved = want
    setCapsulePosition(want).catch(() => {})
}

/** 抽屉打开时调用，返回关闭时调用的函数：宽屏把胶囊移到抽屉标题行，最后一个抽屉关掉时移回来 */
export const holdDrawerCapsule = (): (() => void) => {
    drawers++
    syncDrawerCapsule()
    let released = false
    return () => {
        if (released) return
        released = true
        drawers--
        syncDrawerCapsule()
    }
}

/** 移动端安全距离写进页面用的 CSS 变量（顶部状态栏、底部导航条） */
const applySafeArea = (area: SafeArea) => {
    const root = document.documentElement.style
    safeTop = area.top
    root.setProperty("--status-bar-height", `${area.top}px`)
    root.setProperty("--navigation-bar-height", `${area.bottom}px`)
    syncDrawerCapsule()
}

/**
 * 胶囊的位置写进 CSS 变量（--capsule-top 含安全距离），顶栏据此让开胶囊、和胶囊上下居中；
 * 没有胶囊（非沉浸式、独立打开）时去掉变量，样式里按默认值排。
 * 页面的变量只跟默认位置，抽屉移走胶囊时不变，抽屉后面的页面不会跳
 */
const applyCapsule = (rect: Rect) => {
    if (moved && rect.top === moved.top && rect.right === moved.right) return
    moved = null
    capsuleWidth = rect.width
    const root = document.documentElement.style
    for (const name of ["top", "right", "width", "height"] as const) {
        if (rect.width > 0) {
            root.setProperty(`--capsule-${name}`, `${rect[name]}px`)
        } else {
            root.removeProperty(`--capsule-${name}`)
        }
    }
    if (!rect.width) {
        root.removeProperty("--drawer-capsule-top")
        root.removeProperty("--drawer-capsule-inset")
    }
    syncDrawerCapsule()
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
    const [theme, language, userInfo, safeArea, capsule, movable] = await Promise.all([
        getTheme(),
        getLanguage(),
        getUserInfo(),
        getSafeArea(),
        getCapsuleRect(),
        isSupported("setCapsulePosition"),
    ])
    canMove = movable
    applySafeArea(safeArea)
    applyCapsule(capsule)
    onSafeAreaChange(applySafeArea)
    onCapsuleChange(applyCapsule)
    wideQuery.addEventListener("change", syncDrawerCapsule)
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

/** 宿主轻提示；不在 DooTask 里或调用失败时返回 false，由调用方降级 */
export async function hostToast(kind: "success" | "error" | "warning" | "info", text: string): Promise<boolean> {
    if (!(await hosted())) return false
    try {
        await dooToast[kind](text)
        return true
    } catch {
        return false
    }
}

/** 宿主提示框；不在 DooTask 里或调用失败时返回 false，由调用方降级 */
export async function hostDialog(kind: "alert" | "info" | "success" | "warning" | "error", options: DialogOptions): Promise<boolean> {
    if (!(await hosted())) return false
    try {
        await dooDialog[kind](options)
        return true
    } catch {
        return false
    }
}

/** 宿主确认框；不在 DooTask 里或调用失败时返回 null，由调用方降级 */
export async function hostConfirm(options: DialogOptions): Promise<boolean | null> {
    if (!(await hosted())) return null
    try {
        return await dooDialog.confirm(options)
    } catch {
        return null
    }
}
