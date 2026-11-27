/**
 * 颜色 token，同 DooTask 主题（主程序 resources/web/src/styles/tokens.css），深浅各一套。
 * 界面靠色块分层、不用边框和投影：页面不铺底，透出 DooTask 的 canvas；卡片是 block；输入框、标签是半透明 fill。
 *
 * 这里是唯一来源：applyTokens 写成 CSS 变量给样式和 Tailwind 用，Naive UI 的主题覆盖和图表直接取值。
 */
const light = {
    /** canvas：应用默认底色（页面不铺底，透出 DooTask 的这个颜色）；抽屉底色 */
    canvas: "#FFFFFF",
    /** block：放在 canvas 上的色块（卡片）；block-hover 悬停 / 按下 */
    block: "#F7F8FA",
    "block-hover": "#F0F1F4",
    /** segment：分段切换选中项 */
    segment: "#FFFFFF",
    /** surface：输入框聚焦时的底；overlay：下拉、弹窗等浮层 */
    surface: "#FFFFFF",
    overlay: "#FFFFFF",
    mask: "rgba(0, 0, 0, 0.4)",
    /** fill：半透明填充（输入框、标签、按钮），叠在什么底色上都成立 */
    fill: "rgba(8, 20, 56, 0.06)",
    "fill-hover": "rgba(8, 20, 56, 0.04)",
    "fill-pressed": "rgba(8, 20, 56, 0.08)",
    "fill-strong": "rgba(8, 20, 56, 0.17)",
    separator: "rgba(8, 20, 56, 0.06)",
    text: "#1F2329",
    "text-2": "#646A73",
    "text-3": "#8F959E",
    "text-4": "#BBBFC4",
    /** brand：主色实底（按钮、开关、进度）；primary-text：主色文字；primary-soft：主色浅底 */
    brand: "#84C56A",
    "brand-hover": "#96CE80",
    "brand-pressed": "#79B461",
    "primary-text": "#347D1A",
    "primary-soft": "rgba(132, 197, 106, 0.14)",
    warning: "#F5A524",
    "warning-text": "#A05E00",
    "warning-soft": "rgba(245, 165, 36, 0.14)",
    danger: "#F04A4A",
    "danger-hover": "#F26565",
    "danger-text": "#D12C32",
    "danger-soft": "rgba(240, 74, 74, 0.1)",
    info: "#2F7AE5",
    "info-text": "#1C6BD5",
    "info-soft": "rgba(47, 122, 229, 0.1)",
    link: "#1C6BD5",
    "input-border-hover": "rgba(132, 197, 106, 0.75)",
    "input-border-focus": "#84C56A",
    "overlay-shadow": "0 0 0 1px rgba(0, 0, 0, 0.06), 0 8px 24px rgba(0, 0, 0, 0.12)",
    "segment-shadow": "0 1px 3px rgba(0, 0, 0, 0.08)",
}

export type Tokens = typeof light

const dark: Tokens = {
    canvas: "#0F0F11",
    block: "#1C1C1E",
    "block-hover": "#242426",
    segment: "#3A3A3C",
    surface: "#1C1C1E",
    overlay: "#2C2C2E",
    mask: "rgba(0, 0, 0, 0.6)",
    fill: "rgba(255, 255, 255, 0.08)",
    "fill-hover": "rgba(255, 255, 255, 0.06)",
    "fill-pressed": "rgba(255, 255, 255, 0.1)",
    "fill-strong": "rgba(255, 255, 255, 0.2)",
    separator: "rgba(255, 255, 255, 0.06)",
    text: "#F2F2F2",
    "text-2": "#AEAEB2",
    "text-3": "#98989D",
    "text-4": "#5C5C60",
    brand: "#5E9E48",
    "brand-hover": "#6BAA54",
    "brand-pressed": "#558F41",
    "primary-text": "#9AD682",
    "primary-soft": "rgba(132, 197, 106, 0.16)",
    warning: "#C98419",
    "warning-text": "#FFB340",
    "warning-soft": "rgba(255, 179, 64, 0.14)",
    danger: "#D9473F",
    "danger-hover": "#E5534B",
    "danger-text": "#FF7A72",
    "danger-soft": "rgba(240, 74, 74, 0.16)",
    info: "#3B82E8",
    "info-text": "#6AA6F5",
    "info-soft": "rgba(106, 166, 245, 0.16)",
    link: "#6AA6F5",
    "input-border-hover": "rgba(132, 197, 106, 0.6)",
    "input-border-focus": "#84C56A",
    "overlay-shadow": "0 0 0 1px rgba(255, 255, 255, 0.08), 0 8px 24px rgba(0, 0, 0, 0.5)",
    "segment-shadow": "none",
}

export const getTokens = (isDark: boolean): Tokens => (isDark ? dark : light)

/**
 * 按主题写 CSS 变量和配色方案。配色方案写在根元素上：和 DooTask 不一致时浏览器会给 iframe 铺不透明的白底，透明背景就透不出 canvas
 */
export const applyTokens = (isDark: boolean) => {
    const root = document.documentElement
    for (const [name, value] of Object.entries(getTokens(isDark))) {
        root.style.setProperty(`--${name}`, value)
    }
    root.style.colorScheme = isDark ? "dark" : "light"
}
