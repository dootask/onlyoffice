<template>
    <n-layout class="root-layout">
        <router-view />

        <!-- 新增复盘 -->
        <AddMultipleDrawer
            v-model:show="addMultipleShow"
            :data="addMultipleData"
            :multipleId="multipleId"
            @close="handleCloseMultiple"
        />
    </n-layout>
</template>

<script lang="ts" setup>
import { onMounted } from "vue"
import { GlobalStore } from "@/store"
import AddMultipleDrawer from "@/views/components/AddMultipleDrawer.vue"
import { backClosesLayers } from "@/utils/dootask"
import utils from "@/utils/utils"

const globalStore = GlobalStore()
let stopIntercept: (() => void) | null = null
const { addMultipleShow, multipleId, addMultipleData } = globalStore.multipleSetup()

// 关闭复盘
const handleCloseMultiple = () => {
    globalStore.$patch((state) => {
        state.addMultipleData = null
        state.multipleId = 0
        state.addMultipleShow = false
    })
}

// 手机返回先关掉打开的弹窗、抽屉
onMounted(() => {
    stopIntercept = backClosesLayers(() => utils.hasOpenLayer(), () => utils.closeTopLayer())
})

onUnmounted(() => {
    stopIntercept?.()
})
</script>
<style lang="less" scoped>
.root-layout {
    @apply absolute w-full bottom-0 top-0 right-0 left-0 min-h-full;
}
</style>
