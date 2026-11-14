/**
 * 深色显示：主程序为深色主题时，浅底的「fresh-*」系列（天空蓝等）改用同色相的深色配色渲染。
 * 只替换渲染时取到的配色，不改导图数据里存的 theme，切回浅色即恢复。
 * 其余主题（经典、冷光、鱼骨、天盘、线框）本身就是深底，原样显示。
 */
/* global kity, kityminder */

const darkThemes = {}
let dark = false

function hsl(h, s, l) {
    return kity.Color.createHSL(h, s, l)
}

// 与 kityminder 内置 fresh 主题的结构一致，只换颜色
function freshDark(h, compact) {
    return {
        'background': '#1C1C1E',

        'root-color': '#FFFFFF',
        'root-background': hsl(h, 37, 45),
        'root-stroke': hsl(h, 37, 45),
        'root-font-size': 16,
        'root-padding': compact ? [6, 12] : [12, 24],
        'root-margin': compact ? 10 : [30, 100],
        'root-radius': 5,
        'root-space': 10,

        'main-color': '#F2F2F2',
        'main-background': hsl(h, 22, 22),
        'main-stroke': hsl(h, 37, 50),
        'main-stroke-width': 1,
        'main-font-size': 14,
        'main-padding': [6, 20],
        'main-margin': compact ? 8 : 20,
        'main-radius': 3,
        'main-space': 5,

        'sub-color': '#D8D8DC',
        'sub-background': 'transparent',
        'sub-stroke': 'none',
        'sub-font-size': 12,
        'sub-padding': compact ? [3, 5] : [5, 10],
        'sub-margin': compact ? [4, 8] : [15, 20],
        'sub-radius': 5,
        'sub-space': 5,

        'connect-color': hsl(h, 30, 45),
        'connect-width': 1,
        'connect-radius': 5,

        'selected-stroke': hsl(h, 60, 70),
        'selected-stroke-width': '3',
        'blur-selected-stroke': hsl(h, 15, 50),

        'marquee-background': hsl(h, 100, 70).set('a', 0.15),
        'marquee-stroke': hsl(h, 37, 60),

        'drop-hint-color': hsl(h, 60, 65),
        'drop-hint-width': 5,

        'order-hint-area-color': hsl(h, 100, 60).set('a', 0.4),
        'order-hint-path-color': hsl(h, 100, 65),
        'order-hint-path-width': 1,

        'text-selection-color': hsl(h, 100, 40),
        'line-height': 1.5,
    }
}

// 色相与 kityminder 内置 fresh 主题一致
const freshHues = {red: 0, soil: 25, green: 122, blue: 204, purple: 246, pink: 334}
Object.keys(freshHues).forEach(name => {
    darkThemes[`fresh-${name}`] = freshDark(freshHues[name], false)
    darkThemes[`fresh-${name}-compat`] = freshDark(freshHues[name], true)
})

const proto = kityminder.Minder.prototype
const getThemeItems = proto.getThemeItems
proto.getThemeItems = function (node) {
    if (dark) {
        const items = darkThemes[this.getTheme(node)]
        if (items) {
            return items
        }
    }
    return getThemeItems.call(this, node)
}

/**
 * 切换深色显示
 * @param {boolean} value 是否深色
 * @param {object|null} minder 已创建的导图实例，传入时立即按新配色重绘
 */
export function setDarkTheme(value, minder) {
    dark = !!value
    if (dark) {
        document.documentElement.setAttribute('data-theme', 'dark')
    } else {
        document.documentElement.removeAttribute('data-theme')
    }
    if (minder) {
        minder.setTheme(minder.getTheme())
        minder.refresh()
    }
}
