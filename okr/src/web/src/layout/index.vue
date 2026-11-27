<template>
    <n-config-provider
        :locale="locale"
        :date-locale="dateLocale"
        :theme="theme"
        :theme-overrides="overrides">
        <n-loading-bar-provider>
            <n-message-provider>
                <n-notification-provider>
                    <n-dialog-provider>
                        <Result v-if="resultCode > 0" />
                        <layout v-else />
                    </n-dialog-provider>
                </n-notification-provider>
            </n-message-provider>
        </n-loading-bar-provider>
    </n-config-provider>
</template>

<style>
.n-message-container {
    margin-top: var(--status-bar-height, 0);
    margin-bottom: var(--navigation-bar-height, 0);
}
</style>
<script lang="ts" setup>
import { GlobalStore } from "@/store"
import { zhCN, dateZhCN, enUS, dateEnUS } from "naive-ui"
import Layout from "./layout.vue"
import result from "../utils/result"
import { computed } from "vue"
import { NLocale } from "naive-ui/es/locales/common/enUS"
import { NDateLocale } from "naive-ui/es/locales"
import { themeOverrides } from "../utils/naive.config"
import { applyTokens } from "../utils/tokens"

const resultCode = result.code()
const globalStore = GlobalStore()
const { themeName, theme } = globalStore.appSetup()
const overrides = computed(() => themeOverrides(themeName.value === "dark"))

nextTick(() => {
    // 添加字体
    if (!document.getElementById("okr-okrfont-style")) {
        const styleTag = document.createElement("style")
        styleTag.setAttribute("id", "okr-okrfont-style")
        styleTag.textContent = `
            @font-face {
                font-family: 'okrfont';  /* Project id 2583385 */
                src: url('${globalStore.baseUrl}/apps/okr/assets/styles/okrfont/iconfont.woff2') format('woff2'),
                url('${globalStore.baseUrl}/apps/okr/assets/styles/okrfont/iconfont.woff') format('woff'),
                url('${globalStore.baseUrl}/apps/okr/assets/styles/okrfont/iconfont.ttf') format('truetype');
            }
            .okrfont {
                font-family: "okrfont", "serif" !important;
                font-style: normal;
                -webkit-font-smoothing: antialiased;
                -moz-osx-font-smoothing: grayscale;
            }
        `
        document.head.appendChild(styleTag)
    }
})

const locale = computed((): NLocale => {
    if (globalStore.language == "en") return enUS
    return zhCN
})

const dateLocale = computed((): NDateLocale => {
    if (globalStore.language == "en") return dateEnUS
    return dateZhCN
})

// 颜色 token 写成 CSS 变量；body 上的 okr-theme-* 类给 Tailwind 的 dark: 变体用
watch(
    themeName,
    (newVal, oldVal) => {
        applyTokens(newVal === "dark")
        document.body.classList.remove("okr-theme-" + oldVal)
        document.body.classList.add("okr-theme-" + newVal)
    },
    { immediate: true },
)
</script>
