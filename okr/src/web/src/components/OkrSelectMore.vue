<template>
    <!-- 下拉分页的底部操作（放在 n-select 的 #action 里）：更多 → 加载中 → 加载完列表往下滚一点露出新的；没有了显示已经到底 -->
    <!-- 用的下拉要加 :reset-menu-on-options-change="false"，不然选项一变列表滚回选中项 -->
    <div ref="rootRef" class="text-center whitespace-nowrap">
        <div v-if="loading" class="flex items-center justify-center gap-[6px] text-text-3">
            <n-spin :size="14" />
            {{ $t('加载中...') }}
        </div>
        <div v-else-if="props.hasMore" class="cursor-pointer" @click.stop="handleMore">{{ $t('更多...') }}</div>
        <div v-else class="text-text-3">{{ $t('已经到底了') }}</div>
    </div>
</template>

<script setup lang="ts">
const props = defineProps({
    hasMore: {
        type: Boolean,
        default: false,
    },
    // 加载下一页，返回 Promise
    load: {
        type: Function as unknown as () => () => Promise<unknown>,
        required: true,
    },
})

// 加载完往下滚的距离：约两行选项
const REVEAL_OFFSET = 68

const rootRef = ref<HTMLElement | null>(null)
const loading = ref(false)

const handleMore = async () => {
    const scroller = rootRef.value?.closest('.n-base-select-menu')?.querySelector<HTMLElement>('.v-vl, .n-scrollbar-container')
    loading.value = true
    try {
        await props.load()
    } finally {
        loading.value = false
    }
    await nextTick()
    requestAnimationFrame(() => scroller?.scrollBy({ top: REVEAL_OFFSET, behavior: 'smooth' }))
}
</script>
