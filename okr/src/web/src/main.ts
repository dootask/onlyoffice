import { createApp } from "vue"
import App from "./layout/index.vue"
import pinia, { GlobalStore } from "./store"
import { UserStore } from "./store/user"
import { routes } from "./routes/routes"
import I18n from "./lang/index"
import createDemoRouter from "./routes"
import "./assets/styles/index.less"
import directives from "@/directives/index"
import { initDooTask } from "@/utils/dootask"

const app = createApp(App)
const route = createDemoRouter(routes)
app.use(route)
app.use(I18n)
app.use(pinia)
app.use(directives)

// 加载
const globalStore = GlobalStore()
globalStore.init().then(async () => {
    // 主题、语言、当前用户跟随 DooTask（挂载前取到，避免首屏闪烁）
    const data = await initDooTask({
        onTheme: (theme) => globalStore.setThemeName(theme),
        onLanguage: (language) => globalStore.setLanguage(language),
    }).catch(() => null)
    if (data) {
        globalStore.setThemeName(data.theme)
        globalStore.setLanguage(data.language)
        UserStore().setUserInfo(data.userInfo)
    }

    // 翻译
    window.$t = I18n.global.t

    // 初始化
    route.isReady().then(() => {
        app.mount("#vite-app")
    })
})
