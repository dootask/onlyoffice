import { computed } from "vue"
import { createPinia, defineStore } from "pinia"
import piniaPluginPersistedstate from "pinia-plugin-persistedstate"
import { ConfigProviderProps, createDiscreteApi, darkTheme, useOsTheme } from "naive-ui"
import { GlobalState } from "./interface"
import { I18nGlobal } from "@/lang"
import { themeOverrides } from "@/utils/naive.config"

export const GlobalStore = defineStore({
    id: "GlobalState",
    state: (): GlobalState => ({
        baseUrl: "",
        language: "zh",
        themeName: "",
        timer: {},
        //
        okrDetailId: 0,
        addMultipleShow: false,
        addMultipleChange: false,
        addMultipleData: null,
        multipleId: 0,
        okrEditData: null,
        okrEdit: false,
        doubleSkip: null,
        // 最近一次保存（编辑）的目标，打开着的详情据此刷新
        okrSaved: { id: 0, seq: 0 },
    }),
    actions: {
        async init() {
            if (["light", "dark"].indexOf(this.themeName) === -1) {
                this.themeName = useOsTheme().value
            }
        },
        openOkrDetails(id: any) {
            this.okrDetailId = id
        },
        markOkrSaved(id: number) {
            this.okrSaved = { id: Number(id), seq: this.okrSaved.seq + 1 }
        },
        setBaseUrl(url: string) {
            this.baseUrl = url
        },
        setThemeName(name: string) {
            this.themeName = name
        },
        setLanguage(language: any) {
            I18nGlobal.locale.value = this.language = language
        },
        appSetup() {
            return {
                themeName: computed(() => {
                    return this.themeName
                }),
                theme: computed(() => {
                    return this.themeName === "dark" ? darkTheme : null
                }),
            }
        },
        okrSetup() {
            return {
                okrEditData: computed(() => {
                    return this.okrEditData
                }),
                okrEdit: computed(() => {
                    return this.okrEdit
                }),
            }
        },
        multipleSetup() {
            return {
                addMultipleShow: computed({
                    get: () => this.addMultipleShow,
                    set: (value) => this.addMultipleShow = value
                }),
                multipleId: computed({
                    get: () => this.multipleId,
                    set: (value) => this.multipleId = value
                }),
                addMultipleData: computed({
                    get: () => this.addMultipleData,
                    set: (value) => this.addMultipleData = value
                }),
            }
        },
        dialogProvider() {
            const { dialog } = createDiscreteApi(["dialog"], {
                configProviderProps: computed<ConfigProviderProps>(() => ({
                    theme: this.themeName === "dark" ? darkTheme : null,
                    themeOverrides: themeOverrides(this.themeName === "dark"),
                })),
            })
            return dialog
        },
        timeout(ms: number, key: string, ...name) {
            return new Promise((resolve) => {
                key = `${key}-${name.join("-")}`
                this.timer[key] && clearTimeout(this.timer[key])
                if (typeof this.timer[key] !== "undefined") {
                    clearTimeout(this.timer[key])
                    delete this.timer[key]
                }
                this.timer[key] = setTimeout(resolve, ms)
            })
        },
    },
})

//
const pinia = createPinia()
pinia.use(piniaPluginPersistedstate)
export default pinia
