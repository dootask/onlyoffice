<template>
    <!--
        右侧抽屉的统一外壳：
        - 标题行样式在 assets/styles/index.less（.okr-drawer-header）；宽屏打开时胶囊移到标题行
        - 宽屏宽度为 width（最多占 90%），窄屏全屏
        - 内容区撑满剩余高度，由内容自己滚动；footer 插槽固定在滚动区下面
        - headless：不要标题行和内容边距，由内容自己画标题栏（详情的标题栏带操作按钮）
    -->
    <n-drawer
        :show="show"
        class="okr-drawer"
        :style="{ '--okr-drawer-width': width }"
        :trap-focus="false"
        @update:show="(value) => emit('update:show', value)"
        @after-enter="emit('afterEnter')"
        @after-leave="emit('afterLeave')">
        <n-drawer-content>
            <template v-if="!headless" #header>
                <div class="okr-drawer-header">
                    <button class="okr-drawer-icon-btn okr-drawer-close" type="button" @click="emit('update:show', false)">
                        <n-icon class="md:hidden" size="24" :component="ChevronBack" />
                        <n-icon class="max-md:hidden" size="20" :component="Close" />
                    </button>
                    <span class="okr-drawer-title">{{ title }}</span>
                </div>
            </template>
            <div class="okr-drawer-body" :class="headless ? 'okr-drawer-body--headless' : { 'okr-drawer-body--bare': !$slots.footer }">
                <slot />
            </div>
            <template v-if="$slots.footer" #footer>
                <div class="okr-drawer-footer">
                    <slot name="footer" />
                </div>
            </template>
        </n-drawer-content>
    </n-drawer>
</template>

<script setup lang="ts">
import { ChevronBack, Close } from '@vicons/ionicons5'
import { holdDrawerCapsule } from '@/utils/dootask'

const props = defineProps({
    show: { type: Boolean, default: false },
    title: { type: String, default: '' },
    width: { type: String, default: '600px' },
    headless: { type: Boolean, default: false },
})

const emit = defineEmits(['update:show', 'afterEnter', 'afterLeave'])

// 宽屏开着时胶囊移到标题行，开始关闭就移回去
watchEffect((onCleanup) => {
    if (props.show) onCleanup(holdDrawerCapsule())
})
</script>

<style lang="less">
.okr-drawer.n-drawer {
    // Less 自带 min()，会把这里算成 90%，要原样输出
    width: ~"min(var(--okr-drawer-width), 90%)" !important;
    // 内容左右边距：窄屏同页面（胶囊离右边的距离），宽屏 24
    --okr-drawer-gutter: 24px;
    --n-header-padding: 0 !important;
    --n-body-padding: 0 !important;
    --n-footer-padding: 0 !important;

    @media (max-width: 767px) {
        width: 100% !important;
        --okr-drawer-gutter: var(--capsule-right, 16px);
    }

    .n-drawer-header {
        border-bottom: none;
    }

    .n-drawer-header__main {
        flex: 1;
        min-width: 0;
    }

    .n-drawer-footer {
        border-top: none;
    }

    .n-drawer-body-content-wrapper {
        position: relative;
        height: 100%;
    }
}

.okr-drawer-body {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    padding: 8px var(--okr-drawer-gutter) 16px;
    overflow: hidden;

    // 没有底部按钮时内容自己让出手机底部导航条
    &--bare {
        padding-bottom: calc(var(--navigation-bar-height, 0px) + 16px);
    }

    &--headless {
        padding: 0;
    }
}

// 按钮固定在滚动区下面：宽屏靠右，窄屏整行宽
.okr-drawer-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    width: 100%;
    padding: 12px var(--okr-drawer-gutter) calc(var(--navigation-bar-height, 0px) + 16px);

    @media (max-width: 767px) {
        .n-button {
            flex: 1;
        }
    }
}
</style>
